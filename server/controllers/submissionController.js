
const mongoose = require("mongoose");

const Assignment = require("../models/Assignment");
const Submission = require("../models/Submission");
const Batch = require("../models/Batch");
const Course = require("../models/Course");
const Enrollment = require("../models/Enrollment");
const Membership = require("../models/Membership");
const User = require("../models/User");

const {
    createSubmissionSchema,
} = require("../validators/submissionValidator");


// ==========================================
// Common helper functions
// ==========================================

const fail = (res, status, message) =>
    res.status(status).json({
        success: false,
        message,
    });


const reject = (status, message) => ({
    status,
    message,
});


const actorScope = req => ({
    organizationId: req.tenant.organizationId,
    studentMembershipId: req.tenant.membership._id,
});


const assignmentScope = req => ({
    organizationId: req.tenant.organizationId,
    studentMembershipIds: req.tenant.membership._id,
    status: "published",
});


const publicFields =
    "batchId title instructions maxMarks dueAt publishedAt";


const submissionFields =
    "assignmentId batchId answer status submittedAt marks feedback evaluatedAt";

// ==========================================
// Verify eligible student
// ==========================================

const eligibleStudent = async (req, session) => {

    const member = await Membership.exists({

        _id: req.tenant.membership._id,

        organizationId: req.tenant.organizationId,

        userId: req.user._id,

        status: "active",

        roles: "student",

    }).session(session);


    return member && await User.exists({

        _id: req.user._id,

        accountStatus: "active",

        roles: "student",

    }).session(session);
};


// ==========================================
// Error handling
// ==========================================

const handleError = (res, error) => {

    if (error.code === 11000) {
        return fail(
            res,
            409,
            "Assignment already submitted."
        );
    }


    if (error.code === "DEADLINE_PASSED") {
        return fail(
            res,
            409,
            "Submission deadline has passed."
        );
    }


    console.error(
        "Submission error:",
        error.name,
        error.code || ""
    );


    return fail(
        res,
        500,
        "Unable to process assignment request."
    );
};


// ==========================================
// Student assignment retrieval
// ==========================================

const readReport = async (req, res, detail) => {

    res.set("Cache-Control", "no-store");


    const page = req.query.page ?? "1";


    if (
        detail &&
        !mongoose.isObjectIdOrHexString(
            req.params.assignmentId
        )
    ) {
        return fail(
            res,
            400,
            "Invalid assignment ID."
        );
    }


    if (
        !detail &&
        (
            typeof page !== "string" ||
            !/^[1-9]\d{0,3}$/.test(page)
        )
    ) {
        return fail(res, 400, "Invalid page.");
    }


    try {

        const result = await mongoose.connection.transaction(

            async session => {

                // Verify requesting student

                if (!await eligibleStudent(req, session)) {
                    return reject(
                        403,
                        "Student access denied."
                    );
                }


                // ==================================
                // Individual assignment details
                // ==================================

                if (detail) {

                    const assignment =
                        await Assignment.findOne({

                            ...assignmentScope(req),

                            _id: req.params.assignmentId,

                        })
                            .select(publicFields)
                            .session(session)
                            .lean();


                    if (!assignment) {
                        return reject(
                            404,
                            "Assignment not found."
                        );
                    }


                    const submission =
                        await Submission.findOne({

                            ...actorScope(req),

                            assignmentId: assignment._id,

                        })
                            .select(submissionFields)
                            .session(session)
                            .lean();


                    return {
                        status: 200,

                        data: {
                            assignment,
                            submission,
                        },
                    };
                }


                // ==================================
                // Paginated assignment listing
                // ==================================

                const rows = await Assignment.find(
                    assignmentScope(req)
                )

                    .select(
                        "batchId title maxMarks dueAt publishedAt"
                    )

                    .sort({
                        dueAt: 1,
                        _id: 1,
                    })

                    .skip((Number(page) - 1) * 50)

                    .limit(51)

                    .session(session)

                    .lean();


                const assignments = rows.slice(0, 50);


                const submissions =
                    await Submission.find({

                        ...actorScope(req),

                        assignmentId: {
                            $in: assignments.map(
                                a => a._id
                            ),
                        },

                    })
                        .select("assignmentId status")
                        .session(session)
                        .lean();


                const statuses = new Map(

                    submissions.map(s => [
                        String(s.assignmentId),
                        s.status,
                    ])
                );


                return {
                    status: 200,

                    data: {

                        assignments: assignments.map(a => ({

                            ...a,

                            submissionStatus:
                                statuses.get(String(a._id)) ??
                                "not_submitted",

                        })),

                        page: Number(page),

                        hasMore: rows.length > 50,
                    },
                };

            },

            {
                readConcern: {
                    level: "snapshot",
                },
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

            data: result.data,

        });

    } catch (error) {
        return handleError(res, error);
    }
};


// ==========================================
// 1. Get student's assignments
// ==========================================

const getMyAssignments = (req, res) =>
    readReport(req, res, false);


// ==========================================
// 2. Get assignment details
// ==========================================

const getMyAssignmentDetails = (req, res) =>
    readReport(req, res, true);


// ==========================================
// 3. Create student submission
// ==========================================

const createSubmission = async (req, res) => {

    res.set("Cache-Control", "no-store");


    if (
        !mongoose.isObjectIdOrHexString(
            req.params.assignmentId
        )
    ) {
        return fail(
            res,
            400,
            "Invalid assignment ID."
        );
    }


    const parsed =
        createSubmissionSchema.safeParse(req.body);


    if (!parsed.success) {
        return fail(
            res,
            400,
            "Invalid submission payload."
        );
    }


    try {

        const result = await mongoose.connection.transaction(

            async session => {

                // Verify active student

                if (!await eligibleStudent(req, session)) {
                    return reject(
                        403,
                        "Student access denied."
                    );
                }


                // Verify published assignment
                // and student roster membership

                const assignment =
                    await Assignment.findOne({

                        ...assignmentScope(req),

                        _id: req.params.assignmentId,

                    })
                        .session(session)
                        .lean();


                if (!assignment) {
                    return reject(
                        404,
                        "Assignment not found."
                    );
                }


                const filter = {

                    ...actorScope(req),

                    assignmentId: assignment._id,

                };


                // Prevent duplicate submissions

                if (
                    await Submission.exists(filter)
                        .session(session)
                ) {
                    return reject(
                        409,
                        "Assignment already submitted."
                    );
                }


                // Verify submission deadline

                if (
                    assignment.dueAt.getTime() <= Date.now()
                ) {
                    return reject(
                        409,
                        "Submission deadline has passed."
                    );
                }


                // Verify active batch

                const batchFilter = {

                    _id: assignment.batchId,

                    organizationId: filter.organizationId,

                    status: "active",

                };


                const batch = await Batch.findOne(
                    batchFilter
                )
                    .session(session)
                    .lean();


                if (!batch) {
                    return reject(
                        409,
                        "Batch is not active."
                    );
                }


                // Verify active parent course

                if (!await Course.exists({

                    _id: batch.courseId,

                    organizationId: filter.organizationId,

                    status: "active",

                }).session(session)) {

                    return reject(
                        409,
                        "Parent course is not active."
                    );
                }


                // Verify active enrollment

                if (!await Enrollment.exists({

                    organizationId: filter.organizationId,

                    batchId: batch._id,

                    studentMembershipId:
                        filter.studentMembershipId,

                    status: "active",

                }).session(session)) {

                    return reject(
                        409,
                        "Active enrollment required."
                    );
                }


                // Coordinate concurrent operations

                const lock = await Batch.updateOne(

                    batchFilter,

                    {
                        $inc: {
                            assignmentRevision: 1,
                        },
                    },

                    {
                        session,
                        timestamps: false,
                    }
                );


                if (lock.matchedCount !== 1) {
                    return reject(
                        409,
                        "Batch unavailable."
                    );
                }


                // Recheck deadline after acquiring lock

                const submittedAt = new Date();


                if (submittedAt >= assignment.dueAt) {

                    const error = new Error(
                        "Submission deadline has passed."
                    );

                    error.code = "DEADLINE_PASSED";

                    throw error;
                }


                // Save student submission

                const submission = new Submission({

                    ...filter,

                    batchId: batch._id,

                    answer: parsed.data.answer,

                    submittedAt,

                });


                await submission.save({ session });


                return {

                    status: 201,

                    submission: {

                        _id: submission._id,

                        assignmentId:
                            submission.assignmentId,

                        batchId: submission.batchId,

                        answer: submission.answer,

                        status: submission.status,

                        submittedAt:
                            submission.submittedAt,

                    },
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
                submission: result.submission,
            },

        });

    } catch (error) {
        return handleError(res, error);
    }
};


module.exports = {

    getMyAssignments,

    getMyAssignmentDetails,

    createSubmission,

};
