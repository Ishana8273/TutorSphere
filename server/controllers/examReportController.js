
const mongoose = require("mongoose");
const Examination = require("../models/Examination");
const ExamPaperResult = require("../models/ExamPaperResult");
const Membership = require("../models/Membership");
const User = require("../models/User");
const ParentStudentLink = require("../models/ParentStudentLink");

const validId = id => mongoose.isObjectIdOrHexString(id);

const fail = (res, status, message) =>
    res.status(status).json({ success: false, message });

const reject = (status, message) => ({ status, message });

const publicFields =
    "batchId title papers status scheduledAt resultsPublishedAt";

const visibleStatuses = [
    "scheduled",
    "results_published",
];


// Verify active membership and user account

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


// Return permitted examination information

function publicExam(exam) {

    return {

        _id: exam._id,

        batchId: exam.batchId,

        title: exam.title,

        status: exam.status,

        scheduledAt: exam.scheduledAt,

        resultsPublishedAt:
            exam.resultsPublishedAt ?? null,

        papers: [...exam.papers]

            .sort((a, b) =>
                a.startAt - b.startAt ||
                String(a._id).localeCompare(String(b._id))
            )

            .map(p => ({

                _id: p._id,

                subject: p.subject,

                startAt: p.startAt,

                endAt: p.endAt,

                maxMarks: p.maxMarks,

            })),
    };
}


// Calculate individual report card

function buildResult(exam, docs, studentId) {

    const timetable = publicExam(exam);

    const invalid = () => {
        throw new Error(
            "Invalid published examination marks."
        );
    };

    if (
        exam.status !== "results_published" ||
        !(exam.resultsPublishedAt instanceof Date) ||
        !Number.isFinite(exam.resultsPublishedAt.getTime()) ||
        timetable.papers.length < 1 ||
        timetable.papers.length > 20 ||
        docs.length !== timetable.papers.length
    ) {
        invalid();
    }

    const byPaper = new Map(
        docs.map(d => [String(d.paperId), d])
    );

    if (
        byPaper.size !== docs.length ||
        new Set(
            timetable.papers.map(p => String(p._id))
        ).size !== docs.length
    ) {
        invalid();
    }

    let totalMaxMarks = 0;
    let marksObtained = 0;
    let attended = 0;

    const papers = timetable.papers.map(paper => {

        const doc = byPaper.get(String(paper._id));

        if (
            !doc ||
            String(doc.batchId) !== String(exam.batchId) ||
            !Array.isArray(doc.entries) ||
            doc.entries.length !== 1 ||
            !Number.isInteger(paper.maxMarks) ||
            paper.maxMarks < 1 ||
            paper.maxMarks > 1000
        ) {
            invalid();
        }

        const row = doc.entries[0];

        if (
            String(row.studentMembershipId) !==
            String(studentId)
        ) {
            invalid();
        }

        if (row.status === "present") {

            if (
                !Number.isInteger(row.marks) ||
                row.marks < 0 ||
                row.marks > paper.maxMarks
            ) {
                invalid();
            }

            marksObtained += row.marks;

            attended++;

        } else if (
            row.status !== "absent" ||
            row.marks !== null
        ) {
            invalid();
        }

        totalMaxMarks += paper.maxMarks;

        return {

            ...paper,

            status: row.status,

            marks: row.marks,

        };
    });

    return {

        studentMembershipId: studentId,

        examination: {
            ...timetable,
            papers,
        },

        summary: {

            paperCount: papers.length,

            attended,

            absent: papers.length - attended,

            marksObtained,

            totalMaxMarks,

            percentage: Number(
                (100 * marksObtained / totalMaxMarks)
                    .toFixed(2)
            ),

        },
    };
}


// Shared student and parent examination reader

async function readExam(req, res, forParent, detail) {

    res.set("Cache-Control", "no-store");

    const { examinationId } = req.params;

    const { page = "1", status } = req.query;

    const studentId = forParent
        ? req.params.studentMembershipId
        : req.tenant.membership._id;

    if (
        !validId(studentId) ||
        (detail && !validId(examinationId))
    ) {
        return fail(
            res,
            400,
            "Invalid student membership or examination ID."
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

    if (
        !detail &&
        status !== undefined &&
        !visibleStatuses.includes(status)
    ) {
        return fail(
            res,
            400,
            "Invalid examination status filter."
        );
    }

    try {

        const result =
            await mongoose.connection.transaction(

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
                            "Examination access denied."
                        );
                    }

                    let student = actor;


                    // Verify parent-child relationship

                    if (forParent) {

                        const link =
                            await ParentStudentLink.exists({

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


                    // Restrict access to the student's roster

                    const scope = {

                        organizationId: actor.organizationId,

                        studentMembershipIds: student._id,

                    };


                    // Retrieve examination timetable

                    if (!detail) {

                        const rows = await Examination.find({

                            ...scope,

                            status: status ?? {
                                $in: visibleStatuses,
                            },

                        })
                            .select(publicFields)

                            .sort({
                                scheduledAt: -1,
                                _id: -1,
                            })

                            .skip((Number(page) - 1) * 50)

                            .limit(51)

                            .session(session)

                            .lean();

                        return {

                            status: 200,

                            data: {

                                studentMembershipId: student._id,

                                examinations: rows
                                    .slice(0, 50)
                                    .map(publicExam),

                                page: Number(page),

                                hasMore: rows.length > 50,

                            },
                        };
                    }


                    // Retrieve published examination only

                    const exam = await Examination.findOne({

                        ...scope,

                        _id: examinationId,

                        status: "results_published",

                    })
                        .select(publicFields)
                        .session(session)
                        .lean();

                    if (!exam) {

                        return reject(
                            404,
                            "Published examination result not found."
                        );
                    }


                    // Retrieve only the authorized student's marks

                    const docs = await ExamPaperResult.aggregate([

                        {
                            $match: {

                                organizationId:
                                    actor.organizationId,

                                examinationId: exam._id,

                            },
                        },

                        {
                            $project: {

                                _id: 0,

                                paperId: 1,

                                batchId: 1,

                                entries: {

                                    $map: {

                                        input: {

                                            $filter: {

                                                input: "$entries",

                                                as: "entry",

                                                cond: {

                                                    $eq: [
                                                        "$$entry.studentMembershipId",
                                                        student._id,
                                                    ],

                                                },
                                            },
                                        },

                                        as: "entry",

                                        in: {

                                            studentMembershipId:
                                                "$$entry.studentMembershipId",

                                            status: "$$entry.status",

                                            marks: "$$entry.marks",

                                        },
                                    },
                                },
                            },
                        },

                    ]).session(session);


                    return {

                        status: 200,

                        data: {

                            report: buildResult(
                                exam,
                                docs,
                                student._id
                            ),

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
            "Examination report error:",
            error.name,
            error.code || ""
        );

        return fail(
            res,
            500,
            "Unable to retrieve examination report."
        );
    }
}


// Export controller functions

module.exports = {

    getMyExaminations: (req, res) =>
        readExam(req, res, false, false),

    getMyExamResult: (req, res) =>
        readExam(req, res, false, true),

    getChildExaminations: (req, res) =>
        readExam(req, res, true, false),

    getChildExamResult: (req, res) =>
        readExam(req, res, true, true),

};

