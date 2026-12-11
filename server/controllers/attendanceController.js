
const mongoose = require("mongoose");

const Batch = require("../models/Batch");
const ClassSession = require("../models/ClassSession");

const {
    markAttendanceSchema,
    finalizeAttendanceSchema,
} = require("../validators/attendanceValidator");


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


const isAdmin = req =>
    req.tenant.membership.roles.includes("admin");


// ==========================================
// Administrator or assigned tutor access
// ==========================================

const canAccess = (req, batch) => isAdmin(req) || (

    batch.status === "active" &&

    req.tenant.membership.roles.includes("tutor") &&

    req.user.roles.includes("tutor") &&

    String(batch.tutorMembershipId) ===
        String(req.tenant.membership._id)

);


const handleError = (res, error) => {

    console.error(
        "Attendance error:",
        error.name,
        error.code || ""
    );

    return fail(
        res,
        500,
        "Unable to process attendance request."
    );
};


// ==========================================
// Protect staff session reads
// ==========================================

const requireAttendanceBatch = async (
    req, res, next
) => {

    if (!validId(req.params.batchId)) {
        return fail(res, 400, "Invalid batch ID.");
    }

    try {

        const batch = await Batch.findOne(
            batchScope(req)
        ).lean();

        if (!batch) {
            return fail(res, 404, "Batch not found.");
        }

        if (!canAccess(req, batch)) {
            return fail(
                res,
                403,
                "Batch attendance access denied."
            );
        }

        res.set("Cache-Control", "no-store");

        return next();

    } catch (error) {
        return handleError(res, error);
    }
};


// ==========================================
// Transactional attendance mutation
// ==========================================

const changeAttendance = async (
    req, res, finalize
) => {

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

    const parsed = finalize

        ? finalizeAttendanceSchema.safeParse(
            req.body ?? {}
        )

        : markAttendanceSchema.safeParse(req.body);


    if (!parsed.success) {
        return fail(
            res,
            400,
            "Invalid attendance payload."
        );
    }

    try {

        const result = await mongoose.connection.transaction(
            async session => {

                const filter = batchScope(req);

                const batch = await Batch.findOne(
                    filter
                )
                    .session(session)
                    .lean();


                if (!batch) {
                    return {
                        status: 404,
                        message: "Batch not found.",
                    };
                }


                // Check administrator or assigned tutor

                if (!canAccess(req, batch)) {
                    return {
                        status: 403,
                        message: "Batch attendance access denied.",
                    };
                }


                if (batch.status !== "active") {
                    return {
                        status: 409,
                        message: "Batch is not active.",
                    };
                }


                // Retrieve tenant-scoped session

                const doc = await ClassSession.findOne({

                    _id: req.params.sessionId,

                    organizationId:
                        req.tenant.organizationId,

                    batchId: batch._id,

                }).session(session);


                if (!doc) {
                    return {
                        status: 404,
                        message: "Session not found.",
                    };
                }


                // Finalized attendance is read-only

                if (doc.status === "finalized") {

                    if (finalize) {
                        return {
                            status: 200,
                            classSession: doc,
                        };
                    }

                    return {
                        status: 409,
                        message: "Attendance is finalized.",
                    };
                }


                // Session timing restrictions (IST)

                const now = new Date();

                const boundary = finalize
                    ? doc.endTime
                    : doc.startTime;

                const boundaryTime = Date.parse(
                    `${doc.date}T${boundary}:00+05:30`
                );


                if (
                    !Number.isFinite(boundaryTime) ||
                    now.getTime() < boundaryTime
                ) {

                    return {
                        status: 409,

                        message: finalize
                            ? "Session has not ended."
                            : "Session has not started.",
                    };
                }


                // ==================================
                // Finalize attendance
                // ==================================

                if (finalize) {

                    if (doc.roster.some(
                        row => row.status === "unmarked"
                    )) {

                        return {
                            status: 409,
                            message: "Mark every student before finalizing.",
                        };
                    }

                    doc.status = "finalized";

                    doc.finalizedBy = req.user._id;

                    doc.finalizedAt = now;

                } else {

                    // ==============================
                    // Bulk attendance marking
                    // ==============================

                    const roster = new Map(

                        doc.roster.map(row => [

                            String(
                                row.studentMembershipId
                            ),

                            row,

                        ])
                    );


                    // Reject students outside snapshot

                    if (parsed.data.marks.some(

                        mark => !roster.has(
                            mark.studentMembershipId
                        )

                    )) {

                        return {
                            status: 400,
                            message: "Student is not in the session roster.",
                        };
                    }


                    // Apply attendance updates

                    for (const mark of parsed.data.marks) {

                        const row = roster.get(
                            mark.studentMembershipId
                        );

                        row.status = mark.status;

                        row.markedBy = req.user._id;

                        row.markedAt = now;
                    }
                }


                // Coordinate concurrent batch changes

                const lock = await Batch.updateOne(

                    {
                        ...filter,
                        status: "active",
                    },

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


                // Commit attendance changes

                await doc.save({ session });


                return {
                    status: 200,
                    classSession: doc,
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


        res.set("Cache-Control", "no-store");


        return res.status(200).json({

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
// Public controller functions
// ==========================================

const markAttendance = (req, res) =>
    changeAttendance(req, res, false);


const finalizeAttendance = (req, res) =>
    changeAttendance(req, res, true);


module.exports = {
    requireAttendanceBatch,
    markAttendance,
    finalizeAttendance,
};
