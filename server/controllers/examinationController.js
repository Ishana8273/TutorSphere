
const mongoose = require("mongoose");

const Examination = require("../models/Examination");
const Batch = require("../models/Batch");
const Course = require("../models/Course");
const Enrollment = require("../models/Enrollment");
const Membership = require("../models/Membership");
const User = require("../models/User");

const {
    createExaminationSchema,
    updateExaminationSchema,
    scheduleExaminationSchema,
} = require("../validators/examinationValidator");


// Common helpers

const validId = id =>
    mongoose.isObjectIdOrHexString(id);

const fail = (res, status, message) =>
    res.status(status).json({
        success: false,
        message,
    });

const errorResult = (status, message) => ({
    status,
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
    console.error(
        "Examination error:",
        error.name,
        error.code || ""
    );

    return fail(
        res,
        500,
        "Unable to process examination request."
    );
};


// Capture eligible examination students

const getEligibleStudents = async (req, session) => {

    const rows = await Enrollment.find({
        ...scope(req),
        status: "active",
    })
        .select("studentMembershipId")
        .session(session)
        .lean();

    const members = await Membership.find({

        organizationId: req.tenant.organizationId,

        _id: {
            $in: rows.map(
                row => row.studentMembershipId
            ),
        },

        roles: "student",
        status: "active",

    })
        .select("userId")
        .session(session)
        .lean();

    const users = await User.find({

        _id: {
            $in: members.map(
                member => member.userId
            ),
        },

        roles: "student",
        accountStatus: "active",

    })
        .select("_id")
        .session(session)
        .lean();

    const eligible = new Set(
        users.map(user => String(user._id))
    );

    return members
        .filter(member =>
            eligible.has(String(member.userId))
        )
        .map(member => member._id);
};


// Transactional create, edit and schedule

const mutateExamination = async (req, res, action) => {

    res.set("Cache-Control", "no-store");

    if (
        !validId(req.params.batchId) ||
        (
            action !== "create" &&
            !validId(req.params.examinationId)
        )
    ) {
        return fail(
            res,
            400,
            "Invalid batch or examination ID."
        );
    }

    const schema = action === "create"
        ? createExaminationSchema
        : action === "edit"
            ? updateExaminationSchema
            : scheduleExaminationSchema;

    const parsed = schema.safeParse(
        req.body === undefined && action === "schedule"
            ? {}
            : req.body
    );

    if (!parsed.success) {
        return fail(
            res,
            400,
            "Invalid examination payload."
        );
    }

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
                    return errorResult(
                        404,
                        "Active batch not found."
                    );
                }

                if (!await Course.exists({

                    _id: batch.courseId,
                    organizationId: batch.organizationId,
                    status: "active",

                }).session(session)) {

                    return errorResult(
                        409,
                        "Parent course is not active."
                    );
                }

                let examination;

                // Create examination draft

                if (action === "create") {

                    examination = new Examination({

                        ...scope(req),
                        ...parsed.data,
                        createdBy: req.user._id,

                    });

                } else {

                    examination = await Examination.findOne({

                        ...scope(req),
                        _id: req.params.examinationId,

                    }).session(session);

                    if (!examination) {
                        return errorResult(
                            404,
                            "Examination not found."
                        );
                    }

                    if (examination.status !== "draft") {

                        if (
                            action === "schedule" &&
                            examination.status === "scheduled"
                        ) {
                            return {
                                status: 200,
                                examination,
                            };
                        }

                        return errorResult(
                            409,
                            "Only draft examinations may be changed."
                        );
                    }

                    if (action === "edit") {
                        examination.set(parsed.data);
                    }
                }

                // Validate paper start times

                if (
                    action !== "schedule" &&
                    parsed.data.papers &&
                    parsed.data.papers.some(
                        p => p.startAt.getTime() <= Date.now()
                    )
                ) {
                    return errorResult(
                        400,
                        "Paper start times must be in the future."
                    );
                }

                // Schedule examination

                if (action === "schedule") {

                    if (examination.papers.some(
                        p => p.startAt.getTime() <= Date.now()
                    )) {
                        return errorResult(
                            409,
                            "Update past paper start times before scheduling."
                        );
                    }

                    // Check other scheduled examination conflicts

                    const conflict = await Examination.exists({

                        ...scope(req),

                        _id: {
                            $ne: examination._id,
                        },

                        status: {
                            $in: [
                                "scheduled",
                                "results_published",
                            ],
                        },

                        $or: examination.papers.map(p => ({

                            papers: {
                                $elemMatch: {

                                    startAt: {
                                        $lt: p.endAt,
                                    },

                                    endAt: {
                                        $gt: p.startAt,
                                    },

                                },
                            },

                        })),

                    }).session(session);

                    if (conflict) {
                        return errorResult(
                            409,
                            "Another scheduled examination overlaps this timetable."
                        );
                    }

                    // Capture student roster

                    const ids = await getEligibleStudents(
                        req,
                        session
                    );

                    if (!ids.length || ids.length > 500) {
                        return errorResult(
                            409,
                            "Examination requires 1 to 500 eligible students."
                        );
                    }

                    examination.studentMembershipIds = ids;

                    examination.status = "scheduled";

                    examination.scheduledBy = req.user._id;
                }

                // Coordinate concurrent batch changes

                const lock = await Batch.updateOne(

                    filter,

                    {
                        $inc: {
                            examRevision: 1,
                        },
                    },

                    {
                        session,
                        timestamps: false,
                    }
                );

                if (lock.matchedCount !== 1) {
                    return errorResult(
                        409,
                        "Batch unavailable."
                    );
                }

                // Recheck time after acquiring batch write

                if (action === "schedule") {

                    const now = new Date();

                    if (examination.papers.some(
                        p => p.startAt <= now
                    )) {

                        const error = new Error(
                            "Examination start time has passed."
                        );

                        error.code = "EXAM_START_PASSED";

                        throw error;
                    }

                    examination.scheduledAt = now;
                }

                await examination.save({ session });

                return {

                    status: action === "create"
                        ? 201
                        : 200,

                    examination,

                };
            }
        );

        if (!result.examination) {
            return fail(
                res,
                result.status,
                result.message
            );
        }

        return res.status(result.status).json({

            success: true,

            data: {
                examination: result.examination,
            },

        });

    } catch (error) {

        if (error.code === "EXAM_START_PASSED") {
            return fail(res, 409, error.message);
        }

        return handleError(res, error);
    }
};


// Create examination

const createExamination = (req, res) =>
    mutateExamination(req, res, "create");


// Edit draft examination

const updateExamination = (req, res) =>
    mutateExamination(req, res, "edit");


// Schedule examination

const scheduleExamination = (req, res) =>
    mutateExamination(req, res, "schedule");


// Retrieve examinations

const getExaminations = async (req, res) => {

    res.set("Cache-Control", "no-store");

    if (!validId(req.params.batchId)) {
        return fail(res, 400, "Invalid batch ID.");
    }

    const {
        status,
        page = "1",
    } = req.query;

    if (
        status !== undefined &&
        ![
            "draft",
            "scheduled",
            "results_published",
        ].includes(status)
    ) {
        return fail(
            res,
            400,
            "Invalid examination status filter."
        );
    }

    if (
        typeof page !== "string" ||
        !/^[1-9]\d{0,3}$/.test(page)
    ) {
        return fail(res, 400, "Invalid page.");
    }

    try {

        if (!await Batch.exists(batchScope(req))) {
            return fail(res, 404, "Batch not found.");
        }

        const filter = scope(req);

        if (status !== undefined) {
            filter.status = status;
        }

        const rows = await Examination.find(filter)

            .select("title status createdAt scheduledAt")

            .sort({
                createdAt: -1,
                _id: -1,
            })

            .skip((Number(page) - 1) * 50)

            .limit(51)

            .lean();

        return res.status(200).json({

            success: true,

            data: {

                examinations: rows.slice(0, 50),

                page: Number(page),

                hasMore: rows.length > 50,

            },

        });

    } catch (error) {
        return handleError(res, error);
    }
};


// Retrieve examination details

const getExaminationDetails = async (req, res) => {

    res.set("Cache-Control", "no-store");

    if (
        !validId(req.params.batchId) ||
        !validId(req.params.examinationId)
    ) {
        return fail(
            res,
            400,
            "Invalid batch or examination ID."
        );
    }

    try {

        const examination = await Examination.findOne({

            ...scope(req),

            _id: req.params.examinationId,

        }).lean();

        if (!examination) {
            return fail(
                res,
                404,
                "Examination not found."
            );
        }

        return res.status(200).json({

            success: true,

            data: {
                examination,
            },

        });

    } catch (error) {
        return handleError(res, error);
    }
};


module.exports = {

    createExamination,

    getExaminations,

    getExaminationDetails,

    updateExamination,

    scheduleExamination,

};
