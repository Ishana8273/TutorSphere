
const mongoose = require("mongoose");
const { z } = require("zod");

const Batch = require("../models/Batch");
const Examination = require("../models/Examination");
const ExamPaperResult = require("../models/ExamPaperResult");
const Membership = require("../models/Membership");
const User = require("../models/User");


// ==========================================
// Common helpers
// ==========================================

const publishSchema = z.object({}).strict();

const reject = (status, message) => ({
    status,
    message,
});

const fail = (res, status, message) =>
    res.status(status).json({
        success: false,
        message,
    });

const validId = id =>
    mongoose.isObjectIdOrHexString(id);

const validDate = value =>
    value instanceof Date &&
    Number.isFinite(value.getTime());


// ==========================================
// Verify administrator authorization
// ==========================================

async function isActiveAdmin(req, session) {

    const member = await Membership.exists({

        _id: req.tenant.membership._id,

        organizationId: req.tenant.organizationId,

        userId: req.user._id,

        roles: "admin",

        status: "active",

    }).session(session);


    return Boolean(member && await User.exists({

        _id: req.user._id,

        accountStatus: "active",

    }).session(session));
}


// ==========================================
// Verify complete examination marks
// ==========================================

function completeMarks(exam, docs) {

    const roster = new Set(
        exam.studentMembershipIds.map(String)
    );

    const papers = new Map(
        exam.papers.map(p => [String(p._id), p])
    );


    if (
        roster.size < 1 ||
        roster.size > 500 ||
        roster.size !== exam.studentMembershipIds.length ||
        papers.size < 1 ||
        papers.size > 20 ||
        papers.size !== exam.papers.length ||
        docs.length !== papers.size
    ) {
        return false;
    }


    const seenPapers = new Set();


    for (const doc of docs) {

        const key = String(doc.paperId);

        const paper = papers.get(key);


        if (
            !paper ||
            seenPapers.has(key) ||
            String(doc.organizationId) !== String(exam.organizationId) ||
            String(doc.examinationId) !== String(exam._id) ||
            String(doc.batchId) !== String(exam.batchId) ||
            !Number.isInteger(paper.maxMarks) ||
            paper.maxMarks < 1 ||
            paper.maxMarks > 1000 ||
            !Array.isArray(doc.entries) ||
            doc.entries.length !== roster.size
        ) {
            return false;
        }


        seenPapers.add(key);

        const seenStudents = new Set();


        for (const row of doc.entries) {

            const id = String(
                row.studentMembershipId
            );


            if (
                !roster.has(id) ||
                seenStudents.has(id) ||
                !validId(row.markedBy) ||
                !validDate(row.markedAt)
            ) {
                return false;
            }


            seenStudents.add(id);


            if (row.status === "absent") {

                if (row.marks !== null) {
                    return false;
                }

            } else if (row.status === "present") {

                if (
                    !Number.isInteger(row.marks) ||
                    row.marks < 0 ||
                    row.marks > paper.maxMarks
                ) {
                    return false;
                }

            } else {

                return false;
            }
        }
    }

    return true;
}


// ==========================================
// Prepare publication response
// ==========================================

function publicationData(exam) {

    return {

        examination: {

            _id: exam._id,

            batchId: exam.batchId,

            title: exam.title,

            status: exam.status,

            resultsPublishedAt:
                exam.resultsPublishedAt,

            resultsPublishedBy:
                exam.resultsPublishedBy,

        },

        summary: {

            paperCount:
                exam.papers.length,

            studentCount:
                exam.studentMembershipIds.length,

            totalMaxMarks:
                exam.papers.reduce(
                    (sum, p) => sum + p.maxMarks,
                    0
                ),

        },
    };
}


// ==========================================
// Publish examination results
// ==========================================

async function publishExamResults(req, res) {

    res.set("Cache-Control", "no-store");


    const {
        batchId,
        examinationId,
    } = req.params;


    if (![batchId, examinationId].every(validId)) {

        return fail(
            res,
            400,
            "Invalid batch or examination ID."
        );
    }


    const parsed = publishSchema.safeParse(
        req.body === undefined ? {} : req.body
    );


    if (!parsed.success) {

        return fail(
            res,
            400,
            "Invalid result publication payload."
        );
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


                    // Verify active administrator

                    if (!await isActiveAdmin(req, session)) {

                        return reject(
                            403,
                            "Result publication access denied."
                        );
                    }


                    // Verify examination

                    const scope = {

                        _id: examinationId,

                        organizationId,

                        batchId,

                    };


                    const exam = await Examination.findOne(
                        scope
                    )
                        .session(session)
                        .lean();


                    if (!exam) {

                        return reject(
                            404,
                            "Examination not found."
                        );
                    }


                    // Idempotent repeated publication

                    if (exam.status === "results_published") {

                        if (
                            !validDate(exam.resultsPublishedAt) ||
                            !validId(exam.resultsPublishedBy)
                        ) {
                            throw new Error(
                                "Invalid stored publication metadata."
                            );
                        }


                        return {
                            status: 200,
                            data: publicationData(exam),
                        };
                    }


                    // Only scheduled exams can publish results

                    if (exam.status !== "scheduled") {

                        return reject(
                            409,
                            "Only scheduled examinations may publish results."
                        );
                    }


                    // Ensure all examination papers have ended

                    const now = new Date();


                    if (exam.papers.some(p =>
                        !validDate(p.endAt) ||
                        p.endAt > now
                    )) {

                        return reject(
                            409,
                            "All examination papers must end before publication."
                        );
                    }


                    // Retrieve paper result documents

                    const docs = await ExamPaperResult.find({

                        organizationId,

                        examinationId: exam._id,

                    })
                        .session(session)
                        .lean();


                    // Verify complete and valid evaluation

                    if (!completeMarks(exam, docs)) {

                        return reject(
                            409,
                            "Every paper must have valid marks or absence for every roster student."
                        );
                    }


                    // Coordinate concurrent marks updates

                    const lock = await Batch.updateOne(

                        {
                            ...batchFilter,
                            status: batch.status,
                        },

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

                        return reject(
                            409,
                            "Batch unavailable."
                        );
                    }


                    // Finalize and publish results

                    const fields = {

                        status: "results_published",

                        resultsPublishedAt: new Date(),

                        resultsPublishedBy: req.user._id,

                    };


                    const changed = await Examination.updateOne(

                        {
                            ...scope,
                            status: "scheduled",
                        },

                        {
                            $set: fields,
                        },

                        {
                            session,
                            runValidators: true,
                        }
                    );


                    if (changed.matchedCount !== 1) {

                        const error = new Error(
                            "Examination publication state changed."
                        );

                        error.code =
                            "EXAM_PUBLICATION_CONFLICT";

                        throw error;
                    }


                    return {

                        status: 200,

                        data: publicationData({
                            ...exam,
                            ...fields,
                        }),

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

        if (error.code === "EXAM_PUBLICATION_CONFLICT") {

            return fail(
                res,
                409,
                error.message
            );
        }


        console.error(

            "Examination publication error:",

            error.name,

            error.code || ""

        );


        return fail(
            res,
            500,
            "Unable to publish examination results."
        );
    }
}


// ==========================================
// Export controller
// ==========================================

module.exports = {

    publishExamResults,

};
