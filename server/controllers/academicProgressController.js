
const mongoose = require("mongoose");

const Assignment = require("../models/Assignment");
const Submission = require("../models/Submission");
const Membership = require("../models/Membership");
const User = require("../models/User");
const ParentStudentLink = require("../models/ParentStudentLink");


const fail = (res, status, message) =>
    res.status(status).json({
        success: false,
        message,
    });


const reject = (status, message) => ({
    status,
    message,
});


// ==========================================
// Convert IST month to UTC boundaries
// ==========================================

function monthBounds(month) {

    const [year, number] = month.split("-").map(Number);

    const offset = 330 * 60 * 1000;

    return {

        $gte: new Date(
            Date.UTC(year, number - 1, 1) - offset
        ),

        $lt: new Date(
            Date.UTC(year, number, 1) - offset
        ),

    };
}


// ==========================================
// Verify active membership and account
// ==========================================

async function eligibleMember(filter, role, session) {

    const member = await Membership.findOne({

        ...filter,
        status: "active",
        roles: role,

    })
        .select("userId organizationId")
        .session(session)
        .lean();

    if (!member) return null;

    const user = await User.exists({

        _id: member.userId,
        accountStatus: "active",
        roles: role,

    }).session(session);

    return user ? member : null;
}


// ==========================================
// Calculate academic performance
// ==========================================

const percent = (numerator, denominator) =>
    denominator === 0
        ? null
        : Number(
            (100 * numerator / denominator).toFixed(2)
        );


function summarize(raw = {}) {

    const {
        totalAssignments = 0,
        notSubmitted = 0,
        submitted = 0,
        evaluated = 0,
        overdue = 0,
        marksObtained = 0,
        evaluatedMaxMarks = 0,
    } = raw;

    const completed = submitted + evaluated;

    if (
        completed + notSubmitted !== totalAssignments ||
        overdue > notSubmitted ||
        marksObtained < 0 ||
        marksObtained > evaluatedMaxMarks ||
        (evaluated > 0 && evaluatedMaxMarks <= 0)
    ) {
        throw new Error("Invalid academic progress totals.");
    }

    return {

        totalAssignments,
        notSubmitted,
        submitted,
        evaluated,
        completed,
        overdue,
        marksObtained,
        evaluatedMaxMarks,

        completionPercentage:
            percent(completed, totalAssignments),

        performancePercentage:
            percent(marksObtained, evaluatedMaxMarks),

    };
}


const countStatus = status => ({

    $sum: {
        $cond: [
            { $eq: ["$submissionStatus", status] },
            1,
            0,
        ],
    },

});


// ==========================================
// Generate student-specific academic report
// ==========================================

async function getProgress(req, res, forParent) {

    res.set("Cache-Control", "no-store");

    const {
        month,
        page = "1",
    } = req.query;


    if (
        typeof month !== "string" ||
        !/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month)
    ) {
        return fail(res, 400, "Use month=YYYY-MM.");
    }


    if (
        typeof page !== "string" ||
        !/^[1-9]\d{0,3}$/.test(page)
    ) {
        return fail(res, 400, "Invalid page.");
    }


    const studentId = forParent
        ? req.params.studentMembershipId
        : req.tenant.membership._id;


    if (!mongoose.isObjectIdOrHexString(studentId)) {
        return fail(
            res,
            400,
            "Invalid student membership ID."
        );
    }


    try {

        const result = await mongoose.connection.transaction(

            async session => {

                const {
                    organizationId,
                    membership,
                } = req.tenant;


                // Verify requesting user

                const actor = await eligibleMember({

                    _id: membership._id,
                    organizationId,
                    userId: req.user._id,

                }, forParent ? "parent" : "student", session);


                if (!actor) {
                    return reject(
                        403,
                        "Academic progress access denied."
                    );
                }


                let student = actor;


                // Verify parent-child relationship

                if (forParent) {

                    const link = await ParentStudentLink.exists({

                        organizationId,

                        parentMembershipId: actor._id,

                        studentMembershipId: studentId,

                        status: "active",

                    }).session(session);


                    if (!link) {
                        return reject(
                            404,
                            "Linked student not found."
                        );
                    }


                    student = await eligibleMember({

                        _id: studentId,
                        organizationId,

                    }, "student", session);


                    if (!student) {
                        return reject(
                            404,
                            "Linked student not found."
                        );
                    }
                }


                const now = new Date();


                // Academic progress aggregation

                const [report] = await Assignment.aggregate([

                    // 1. Retrieve authorized assignments

                    {
                        $match: {

                            organizationId: actor.organizationId,

                            studentMembershipIds: student._id,

                            status: "published",

                            dueAt: monthBounds(month),

                        },
                    },


                    // 2. Join only the student's submission

                    {
                        $lookup: {

                            from: Submission.collection.name,

                            let: {
                                assignment: "$_id",
                                batch: "$batchId",
                            },

                            pipeline: [

                                {
                                    $match: {

                                        organizationId:
                                            actor.organizationId,

                                        studentMembershipId:
                                            student._id,

                                        $expr: {

                                            $and: [

                                                {
                                                    $eq: [
                                                        "$assignmentId",
                                                        "$$assignment",
                                                    ],
                                                },

                                                {
                                                    $eq: [
                                                        "$batchId",
                                                        "$$batch",
                                                    ],
                                                },

                                            ],
                                        },
                                    },
                                },

                                {
                                    $project: {

                                        _id: 0,
                                        status: 1,
                                        marks: 1,
                                        feedback: 1,
                                        submittedAt: 1,
                                        evaluatedAt: 1,

                                    },
                                },

                            ],

                            as: "submission",

                        },
                    },


                    // 3. Preserve unsubmitted assignments

                    {
                        $unwind: {

                            path: "$submission",

                            preserveNullAndEmptyArrays: true,

                        },
                    },


                    {
                        $set: {

                            submissionStatus: {

                                $ifNull: [
                                    "$submission.status",
                                    "not_submitted",
                                ],

                            },
                        },
                    },


                    // 4. Generate summary and paginated records

                    {
                        $facet: {

                            totals: [

                                {
                                    $group: {

                                        _id: null,

                                        totalAssignments: {
                                            $sum: 1,
                                        },

                                        notSubmitted:
                                            countStatus("not_submitted"),

                                        submitted:
                                            countStatus("submitted"),

                                        evaluated:
                                            countStatus("evaluated"),

                                        overdue: {

                                            $sum: {

                                                $cond: [

                                                    {
                                                        $and: [

                                                            {
                                                                $eq: [
                                                                    "$submissionStatus",
                                                                    "not_submitted",
                                                                ],
                                                            },

                                                            {
                                                                $lte: [
                                                                    "$dueAt",
                                                                    now,
                                                                ],
                                                            },

                                                        ],
                                                    },

                                                    1,
                                                    0,

                                                ],
                                            },
                                        },

                                        marksObtained: {

                                            $sum: {

                                                $cond: [

                                                    {
                                                        $eq: [
                                                            "$submissionStatus",
                                                            "evaluated",
                                                        ],
                                                    },

                                                    "$submission.marks",

                                                    0,

                                                ],
                                            },
                                        },

                                        evaluatedMaxMarks: {

                                            $sum: {

                                                $cond: [

                                                    {
                                                        $eq: [
                                                            "$submissionStatus",
                                                            "evaluated",
                                                        ],
                                                    },

                                                    "$maxMarks",

                                                    0,

                                                ],
                                            },
                                        },
                                    },
                                },

                            ],


                            records: [

                                {
                                    $sort: {
                                        dueAt: 1,
                                        _id: 1,
                                    },
                                },

                                {
                                    $skip: (Number(page) - 1) * 50,
                                },

                                {
                                    $limit: 51,
                                },


                                // 5. Return only permitted fields

                                {
                                    $project: {

                                        _id: 0,

                                        assignmentId: "$_id",

                                        batchId: 1,
                                        title: 1,
                                        dueAt: 1,
                                        maxMarks: 1,
                                        submissionStatus: 1,

                                        submittedAt: {

                                            $ifNull: [
                                                "$submission.submittedAt",
                                                null,
                                            ],

                                        },

                                        marks: {

                                            $cond: [

                                                {
                                                    $eq: [
                                                        "$submissionStatus",
                                                        "evaluated",
                                                    ],
                                                },

                                                "$submission.marks",

                                                null,

                                            ],
                                        },

                                        feedback: {

                                            $cond: [

                                                {
                                                    $eq: [
                                                        "$submissionStatus",
                                                        "evaluated",
                                                    ],
                                                },

                                                "$submission.feedback",

                                                null,

                                            ],
                                        },

                                        evaluatedAt: {

                                            $cond: [

                                                {
                                                    $eq: [
                                                        "$submissionStatus",
                                                        "evaluated",
                                                    ],
                                                },

                                                "$submission.evaluatedAt",

                                                null,

                                            ],
                                        },

                                        overdue: {

                                            $and: [

                                                {
                                                    $eq: [
                                                        "$submissionStatus",
                                                        "not_submitted",
                                                    ],
                                                },

                                                {
                                                    $lte: [
                                                        "$dueAt",
                                                        now,
                                                    ],
                                                },

                                            ],
                                        },
                                    },
                                },

                            ],
                        },
                    },

                ]).session(session);


                const records = report?.records ?? [];


                return {

                    status: 200,

                    report: {

                        studentMembershipId: student._id,

                        month,

                        timeZone: "Asia/Kolkata",

                        summary: summarize(report?.totals[0]),

                        records: records.slice(0, 50),

                        page: Number(page),

                        hasMore: records.length > 50,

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

            data: {
                report: result.report,
            },

        });

    } catch (error) {

        console.error(
            "Academic progress error:",
            error.name,
            error.code || ""
        );

        return fail(
            res,
            500,
            "Unable to retrieve academic progress."
        );
    }
}


// Student's own academic progress

const getMyAcademicProgress = (req, res) =>
    getProgress(req, res, false);


// Parent's linked-child academic progress

const getChildAcademicProgress = (req, res) =>
    getProgress(req, res, true);


module.exports = {

    getMyAcademicProgress,

    getChildAcademicProgress,

};
