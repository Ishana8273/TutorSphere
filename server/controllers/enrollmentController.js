
const mongoose = require("mongoose");

const Batch = require("../models/Batch");
const Enrollment = require("../models/Enrollment");
const Membership = require("../models/Membership");
const User = require("../models/User");

const {
    createEnrollmentSchema,
    updateEnrollmentStatusSchema,
} = require("../validators/enrollmentValidator");


// ==========================================
// Common helper functions
// ==========================================

const fail = (res, status, message) =>
    res.status(status).json({
        success: false,
        message,
    });


const validId = id =>
    mongoose.isObjectIdOrHexString(id);


const batchScope = req => ({
    _id: req.params.batchId,
    organizationId: req.tenant.organizationId,
});


const enrollmentScope = req => ({
    organizationId: req.tenant.organizationId,
    batchId: req.params.batchId,
});


const handleError = (res, error) => {

    if (error.code === 11000) {
        return fail(
            res,
            409,
            "Student already has an enrollment in this batch."
        );
    }

    console.error(
        "Enrollment error:",
        error.name,
        error.code || ""
    );

    return fail(
        res,
        500,
        "Unable to process enrollment request."
    );
};


// ==========================================
// Verify student eligibility
// ==========================================

const eligibleStudent = async (
    organizationId,
    studentMembershipId,
    session
) => {

    const member = await Membership.findOne({
        _id: studentMembershipId,
        organizationId,
        status: "active",
        roles: "student",
    })
        .select("userId")
        .session(session)
        .lean();

    return member && await User.exists({
        _id: member.userId,
        accountStatus: "active",
        roles: "student",
    }).session(session);
};


// ==========================================
// Atomically reserve an available seat
// ==========================================

const reserveSeat = async (req, session) => {

    const result = await Batch.updateOne(
        {
            ...batchScope(req),
            status: "active",

            $expr: {
                $lt: [
                    {
                        $ifNull: [
                            "$activeEnrollmentCount",
                            0,
                        ],
                    },
                    "$capacity",
                ],
            },
        },
        {
            $inc: {
                activeEnrollmentCount: 1,
            },
        },
        {
            session,
            timestamps: false,
        }
    );

    return result.matchedCount === 1;
};


// ==========================================
// Release an occupied seat
// ==========================================

const releaseSeat = async (req, session) => {

    const result = await Batch.updateOne(
        {
            ...batchScope(req),
            status: "active",
            activeEnrollmentCount: { $gt: 0 },
        },
        {
            $inc: {
                activeEnrollmentCount: -1,
            },
        },
        {
            session,
            timestamps: false,
        }
    );

    if (result.matchedCount !== 1) {
        throw new Error(
            "Enrollment counter inconsistent."
        );
    }
};


// ==========================================
// 1. Enroll student
// ==========================================

const createEnrollment = async (req, res) => {

    if (!validId(req.params.batchId)) {
        return fail(res, 400, "Invalid batch ID.");
    }

    const parsed = createEnrollmentSchema.safeParse(
        req.body
    );

    if (!parsed.success) {
        return fail(
            res,
            400,
            "Invalid enrollment details."
        );
    }

    try {

        const result = await mongoose.connection.transaction(
            async session => {

                const batch = await Batch.exists({
                    ...batchScope(req),
                    status: "active",
                }).session(session);

                if (!batch) {
                    return {
                        status: 404,
                        message: "Active batch not found.",
                    };
                }

                const filter = {
                    ...enrollmentScope(req),
                    ...parsed.data,
                };

                if (!await eligibleStudent(
                    filter.organizationId,
                    filter.studentMembershipId,
                    session
                )) {
                    return {
                        status: 404,
                        message: "Eligible student not found.",
                    };
                }

                if (await Enrollment.exists(
                    filter
                ).session(session)) {
                    return {
                        status: 409,
                        message: "Enrollment already exists. Restore it if withdrawn.",
                    };
                }

                if (!await reserveSeat(req, session)) {
                    return {
                        status: 409,
                        message: "Batch full or unavailable.",
                    };
                }

                const enrollment = new Enrollment({
                    ...filter,
                    createdBy: req.user._id,
                });

                await enrollment.save({ session });

                return {
                    status: 201,
                    enrollment,
                };
            }
        );

        if (result.status !== 201) {
            return fail(
                res,
                result.status,
                result.message
            );
        }

        return res.status(201).json({
            success: true,
            data: {
                enrollment: result.enrollment,
            },
        });

    } catch (error) {
        return handleError(res, error);
    }
};


// ==========================================
// 2. Retrieve batch enrollments
// ==========================================

const getEnrollments = async (req, res) => {

    if (!validId(req.params.batchId)) {
        return fail(res, 400, "Invalid batch ID.");
    }

    const status = req.query.status ?? "active";

    if (!["active", "withdrawn"].includes(status)) {
        return fail(
            res,
            400,
            "Invalid enrollment status filter."
        );
    }

    try {

        if (!await Batch.exists(batchScope(req))) {
            return fail(res, 404, "Batch not found.");
        }

        const enrollments = await Enrollment.find({
            ...enrollmentScope(req),
            status,
        })
            .sort({
                createdAt: -1,
                _id: -1,
            })
            .lean();

        return res.status(200).json({
            success: true,
            data: { enrollments },
        });

    } catch (error) {
        return handleError(res, error);
    }
};


// ==========================================
// 3. Withdraw or reactivate enrollment
// ==========================================

const updateEnrollmentStatus = async (req, res) => {

    if (
        !validId(req.params.batchId) ||
        !validId(req.params.enrollmentId)
    ) {
        return fail(
            res,
            400,
            "Invalid batch or enrollment ID."
        );
    }

    const parsed = updateEnrollmentStatusSchema.safeParse(
        req.body
    );

    if (!parsed.success) {
        return fail(
            res,
            400,
            "Invalid enrollment status."
        );
    }

    try {

        const result = await mongoose.connection.transaction(
            async session => {

                const filter = {
                    ...enrollmentScope(req),
                    _id: req.params.enrollmentId,
                };

                const enrollment = await Enrollment.findOne(
                    filter
                ).session(session);

                if (!enrollment) {
                    return {
                        status: 404,
                        message: "Enrollment not found.",
                    };
                }

                // Repeated status requests must not
                // change the enrollment counter.

                if (
                    enrollment.status === parsed.data.status
                ) {
                    return {
                        status: 200,
                        enrollment,
                    };
                }

                if (parsed.data.status === "active") {

                    if (!await eligibleStudent(
                        filter.organizationId,
                        enrollment.studentMembershipId,
                        session
                    )) {
                        return {
                            status: 409,
                            message: "Student is no longer eligible.",
                        };
                    }

                    if (!await reserveSeat(req, session)) {
                        return {
                            status: 409,
                            message: "Batch full or unavailable.",
                        };
                    }

                } else {

                    await releaseSeat(req, session);
                }

                enrollment.status = parsed.data.status;

                await enrollment.save({ session });

                return {
                    status: 200,
                    enrollment,
                };
            }
        );

        if (result.status !== 200) {
            return fail(
                res,
                result.status,
                result.message
            );
        }

        return res.status(200).json({
            success: true,
            data: {
                enrollment: result.enrollment,
            },
        });

    } catch (error) {
        return handleError(res, error);
    }
};


module.exports = {
    createEnrollment,
    getEnrollments,
    updateEnrollmentStatus,
};
