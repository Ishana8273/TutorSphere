
const mongoose = require("mongoose");

const Batch = require("../models/Batch");
const Assignment = require("../models/Assignment");
const Submission = require("../models/Submission");
const Membership = require("../models/Membership");
const User = require("../models/User");

const {
    gradeSubmissionSchema,
} = require("../validators/gradeValidator");


// ==========================================
// Common helpers
// ==========================================

const validId = id =>
    mongoose.isObjectIdOrHexString(id);


const reject = (status, message) => ({
    status,
    message,
});


const fail = (res, status, message) =>
    res.status(status).json({
        success: false,
        message,
    });


const listFields =
    "studentMembershipId assignmentId batchId status submittedAt marks feedback evaluatedBy evaluatedAt";


const detailFields = listFields + " answer";


// ==========================================
// Verify administrator or assigned tutor
// ==========================================

async function canReview(req, batch, session) {

    const member = await Membership.findOne({

        _id: req.tenant.membership._id,

        organizationId: batch.organizationId,

        userId: req.user._id,

        status: "active",

    })
        .select("roles userId")
        .session(session)
        .lean();


    if (!member) return false;


    const user = await User.findOne({

        _id: member.userId,

        accountStatus: "active",

    })
        .select("roles")
        .session(session)
        .lean();


    if (!user) return false;


    return member.roles.includes("admin") || (

        batch.status === "active" &&

        member.roles.includes("tutor") &&

        user.roles.includes("tutor") &&

        String(batch.tutorMembershipId) ===
            String(member._id)
    );
}


// ==========================================
// Shared submission review function
// ==========================================

async function review(req, res, action) {

    res.set("Cache-Control", "no-store");

    const {
        batchId,
        assignmentId,
        submissionId,
    } = req.params;


    if (
        !validId(batchId) ||
        !validId(assignmentId) ||
        (
            action !== "list" &&
            !validId(submissionId)
        )
    ) {
        return fail(
            res,
            400,
            "Invalid batch, assignment or submission ID."
        );
    }


    const page = req.query.page ?? "1";


    if (
        action === "list" &&
        (
            typeof page !== "string" ||
            !/^[1-9]\d{0,3}$/.test(page)
        )
    ) {
        return fail(res, 400, "Invalid page.");
    }


    let grade;


    if (action === "grade") {

        const parsed =
            gradeSubmissionSchema.safeParse(req.body);

        if (!parsed.success) {
            return fail(
                res,
                400,
                "Invalid grade payload."
            );
        }

        grade = parsed.data;
    }


    try {

        const result =
            await mongoose.connection.transaction(

                async session => {

                    const organizationId =
                        req.tenant.organizationId;


                    const batchFilter = {
                        _id: batchId,
                        organizationId,
                    };


                    // Verify tenant-scoped batch

                    const batch = await Batch.findOne(
                        batchFilter
                    )
                        .session(session)
                        .lean();


                    if (!batch) {
                        return reject(
                            404,
                            "Batch not found."
                        );
                    }


                    // Verify staff authorization

                    if (
                        !await canReview(
                            req,
                            batch,
                            session
                        )
                    ) {
                        return reject(
                            403,
                            "Submission review access denied."
                        );
                    }


                    // Verify published assignment

                    const assignment =
                        await Assignment.findOne({

                            _id: assignmentId,

                            organizationId,

                            batchId,

                            status: "published",

                        })
                            .select(
                                "title maxMarks dueAt studentMembershipIds"
                            )
                            .session(session)
                            .lean();


                    if (!assignment) {
                        return reject(
                            404,
                            "Published assignment not found."
                        );
                    }


                    // Restrict queries to assignment roster

                    const scope = {

                        organizationId,

                        batchId,

                        assignmentId,

                        studentMembershipId: {
                            $in: assignment.studentMembershipIds,
                        },

                    };


                    const assignmentInfo = {

                        _id: assignment._id,

                        title: assignment.title,

                        maxMarks: assignment.maxMarks,

                        dueAt: assignment.dueAt,

                    };


                    // ==============================
                    // List submissions
                    // ==============================

                    if (action === "list") {

                        const rows =
                            await Submission.find(scope)

                                .select(listFields)

                                .sort({
                                    studentMembershipId: 1,
                                })

                                .skip(
                                    (Number(page) - 1) * 50
                                )

                                .limit(51)

                                .session(session)

                                .lean();


                        return {
                            status: 200,

                            data: {

                                assignment: assignmentInfo,

                                submissions: rows.slice(0, 50),

                                page: Number(page),

                                hasMore: rows.length > 50,

                            },
                        };
                    }


                    const filter = {

                        ...scope,

                        _id: submissionId,

                    };


                    // ==============================
                    // Retrieve submitted answer
                    // ==============================

                    if (action === "detail") {

                        const submission =
                            await Submission.findOne(filter)

                                .select(detailFields)

                                .session(session)

                                .lean();


                        if (!submission) {
                            return reject(
                                404,
                                "Submission not found."
                            );
                        }


                        return {
                            status: 200,

                            data: {
                                assignment: assignmentInfo,
                                submission,
                            },
                        };
                    }


                    // ==============================
                    // Evaluate submission
                    // ==============================

                    const doc =
                        await Submission.findOne(filter)
                            .session(session);


                    if (!doc) {
                        return reject(
                            404,
                            "Submission not found."
                        );
                    }


                    // Prevent repeated evaluation

                    if (doc.status !== "submitted") {
                        return reject(
                            409,
                            "Submission has already been evaluated."
                        );
                    }


                    // Validate assignment-specific marks

                    if (grade.marks > assignment.maxMarks) {
                        return reject(
                            400,
                            "Marks exceed assignment maximum."
                        );
                    }


                    // Coordinate with concurrent batch changes

                    const lock = await Batch.updateOne(

                        {
                            ...batchFilter,
                            status: batch.status,
                        },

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


                    // Record finalized evaluation

                    doc.marks = grade.marks;

                    doc.feedback = grade.feedback;

                    doc.evaluatedBy = req.user._id;

                    doc.evaluatedAt = new Date();

                    doc.status = "evaluated";


                    await doc.save({ session });


                    const submission =
                        await Submission.findOne(filter)

                            .select(detailFields)

                            .session(session)

                            .lean();


                    return {

                        status: 200,

                        data: {
                            assignment: assignmentInfo,
                            submission,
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

        console.error(
            "Submission review error:",
            error.name,
            error.code || ""
        );

        return fail(
            res,
            500,
            "Unable to process submission review."
        );
    }
}


// ==========================================
// Public controller functions
// ==========================================

const getSubmissions = (req, res) =>
    review(req, res, "list");


const getSubmissionDetails = (req, res) =>
    review(req, res, "detail");


const gradeSubmission = (req, res) =>
    review(req, res, "grade");


module.exports = {

    getSubmissions,

    getSubmissionDetails,

    gradeSubmission,

};
