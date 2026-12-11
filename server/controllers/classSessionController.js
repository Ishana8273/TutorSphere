
const mongoose = require("mongoose");

const Batch = require("../models/Batch");
const Course = require("../models/Course");
const Enrollment = require("../models/Enrollment");
const Membership = require("../models/Membership");
const User = require("../models/User");
const ClassSession = require("../models/ClassSession");

const {
    createClassSessionSchema,
} = require("../validators/classSessionValidator");


// ==========================================
// Common helper functions
// ==========================================

const DAYS = [
    "sun", "mon", "tue", "wed",
    "thu", "fri", "sat",
];

const validId = id =>
    mongoose.isObjectIdOrHexString(id);


const fail = (res, status, message) =>
    res.status(status).json({
        success: false,
        message,
    });


const scope = req => ({
    organizationId: req.tenant.organizationId,
    batchId: req.params.batchId,
});


const batchScope = req => ({
    organizationId: req.tenant.organizationId,
    _id: req.params.batchId,
});


const handleError = (res, error) => {

    if (error.code === 11000) {
        return fail(
            res,
            409,
            "Session already exists for this date."
        );
    }

    console.error(
        "Class session error:",
        error.name,
        error.code || ""
    );

    return fail(
        res,
        500,
        "Unable to process class session request."
    );
};


// ==========================================
// 1. Create class session
// ==========================================

const createClassSession = async (req, res) => {

    if (!validId(req.params.batchId)) {
        return fail(res, 400, "Invalid batch ID.");
    }

    const parsed = createClassSessionSchema.safeParse(
        req.body
    );

    if (!parsed.success) {
        return fail(res, 400, "Invalid session date.");
    }

    const { date } = parsed.data;

    const day = DAYS[
        new Date(
            date + "T00:00:00.000Z"
        ).getUTCDay()
    ];

    try {

        const result = await mongoose.connection.transaction(
            async session => {

                const filter = {
                    ...batchScope(req),
                    status: "active",
                };

                const batch = await Batch.findOne(filter)
                    .session(session)
                    .lean();

                if (!batch) {
                    return {
                        status: 404,
                        message: "Active batch not found.",
                    };
                }

                // Verify active parent course
                const course = await Course.exists({
                    _id: batch.courseId,
                    organizationId: batch.organizationId,
                    status: "active",
                }).session(session);

                if (!course) {
                    return {
                        status: 409,
                        message: "Parent course is not active.",
                    };
                }

                // Check scheduled weekday
                if (!batch.days.includes(day)) {
                    return {
                        status: 400,
                        message: "Date is not a scheduled class day.",
                    };
                }

                // Prevent duplicate class sessions
                if (await ClassSession.exists({
                    ...scope(req),
                    date,
                }).session(session)) {

                    return {
                        status: 409,
                        message: "Session already exists for this date.",
                    };
                }

                // Retrieve active enrollments
                const enrollments = await Enrollment.find({
                    ...scope(req),
                    status: "active",
                })
                    .select("studentMembershipId")
                    .session(session)
                    .lean();

                // Verify active student memberships
                const members = await Membership.find({

                    organizationId: batch.organizationId,

                    _id: {
                        $in: enrollments.map(
                            e => e.studentMembershipId
                        ),
                    },

                    roles: "student",
                    status: "active",

                })
                    .select("userId")
                    .session(session)
                    .lean();

                // Verify active global student accounts
                const users = await User.find({

                    _id: {
                        $in: members.map(
                            m => m.userId
                        ),
                    },

                    roles: "student",
                    accountStatus: "active",

                })
                    .select("_id")
                    .session(session)
                    .lean();

                const eligible = new Set(
                    users.map(u => String(u._id))
                );

                // Build session roster snapshot
                const roster = members
                    .filter(m =>
                        eligible.has(String(m.userId))
                    )
                    .map(m => ({
                        studentMembershipId: m._id,
                        status: "unmarked",
                    }));

                if (!roster.length) {
                    return {
                        status: 409,
                        message: "No eligible enrolled students.",
                    };
                }

                // Coordinate concurrent batch changes
                const lock = await Batch.updateOne(
                    filter,
                    {
                        $inc: {
                            sessionRevision: 1,
                        },
                    },
                    {
                        session,
                        timestamps: false,
                    }
                );

                if (lock.matchedCount !== 1) {
                    return {
                        status: 409,
                        message: "Batch unavailable.",
                    };
                }

                // Save class session
                const classSession = new ClassSession({

                    ...scope(req),

                    date,

                    startTime: batch.startTime,

                    endTime: batch.endTime,

                    timeZone: batch.timeZone,

                    roster,

                    createdBy: req.user._id,
                });

                await classSession.save({ session });

                return {
                    status: 201,
                    classSession,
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
                classSession: result.classSession,
            },
        });

    } catch (error) {
        return handleError(res, error);
    }
};


// ==========================================
// 2. Retrieve monthly class sessions
// ==========================================

const getClassSessions = async (req, res) => {

    if (!validId(req.params.batchId)) {
        return fail(res, 400, "Invalid batch ID.");
    }

    const month = req.query.month;

    if (
        typeof month !== "string" ||
        !/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month)
    ) {
        return fail(
            res,
            400,
            "Use month=YYYY-MM."
        );
    }

    try {

        if (!await Batch.exists(batchScope(req))) {
            return fail(res, 404, "Batch not found.");
        }

        const sessions = await ClassSession.find({

            ...scope(req),

            date: {
                $gte: month + "-01",
                $lte: month + "-31",
            },

        })
            .select("date startTime endTime timeZone status")
            .sort({ date: 1 })
            .lean();

        return res.status(200).json({
            success: true,
            data: { sessions },
        });

    } catch (error) {
        return handleError(res, error);
    }
};


// ==========================================
// 3. Retrieve individual class session
// ==========================================

const getClassSessionDetails = async (req, res) => {

    if (
        !validId(req.params.batchId) ||
        !validId(req.params.sessionId)
    ) {
        return fail(
            res,
            400,
            "Invalid batch or session ID."
        );
    }

    try {

        const classSession = await ClassSession.findOne({

            ...scope(req),

            _id: req.params.sessionId,

        }).lean();

        if (!classSession) {
            return fail(
                res,
                404,
                "Session not found."
            );
        }

        return res.status(200).json({
            success: true,
            data: { classSession },
        });

    } catch (error) {
        return handleError(res, error);
    }
};


module.exports = {
    createClassSession,
    getClassSessions,
    getClassSessionDetails,
};
