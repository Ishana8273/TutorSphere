
const mongoose = require("mongoose");

const Batch = require("../models/Batch");
const Examination = require("../models/Examination");
const ExamPaperResult = require("../models/ExamPaperResult");
const Membership = require("../models/Membership");
const User = require("../models/User");

const {
    recordExamMarksSchema,
} = require("../validators/examMarksValidator");


// ==========================================
// Common helpers
// ==========================================

const reject = (status, message) => ({
    status,
    message,
});

const fail = (res, status, message) =>
    res.status(status).json({
        success: false,
        message,
    });


// ==========================================
// Verify administrator or assigned tutor
// ==========================================

async function canManage(req, batch, session) {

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
// Merge marks with examination roster
// ==========================================

function buildRecords(roster, entries) {

    const saved = new Map(entries.map(row => [

        String(row.studentMembershipId),
        row,

    ]));


    return [...roster]

        .sort((a, b) =>
            String(a).localeCompare(String(b))
        )

        .map(id => {

            const row = saved.get(String(id));

            return {

                studentMembershipId: id,

                status: row?.status ?? "unmarked",

                marks: row?.marks ?? null,

                markedBy: row?.markedBy ?? null,

                markedAt: row?.markedAt ?? null,

            };
        });
}


// ==========================================
// Retrieve or record examination marks
// ==========================================

async function manageMarks(req, res, write) {

    res.set("Cache-Control", "no-store");

    const {
        batchId,
        examinationId,
        paperId,
    } = req.params;


    if (
        ![batchId, examinationId, paperId].every(
            id => mongoose.isObjectIdOrHexString(id)
        )
    ) {
        return fail(
            res,
            400,
            "Invalid batch, examination or paper ID."
        );
    }


    let payload;

    if (write) {

        const parsed =
            recordExamMarksSchema.safeParse(req.body);

        if (!parsed.success) {
            return fail(
                res,
                400,
                "Invalid examination marks payload."
            );
        }

        payload = parsed.data.marks;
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


                    // Verify batch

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

                    if (!await canManage(req, batch, session)) {
                        return reject(
                            403,
                            "Examination marks access denied."
                        );
                    }


                    // Verify examination

                    const exam = await Examination.findOne({

                        _id: examinationId,
                        organizationId,
                        batchId,

                        status: {
                            $in: [
                                "scheduled",
                                "results_published",
                            ],
                        },

                    })
                        .session(session)
                        .lean();


                    if (!exam) {
                        return reject(
                            404,
                            "Scheduled examination not found."
                        );
                    }


                    // Verify subject paper

                    const paper = exam.papers.find(
                        p => String(p._id) ===
                            paperId.toLowerCase()
                    );

                    if (!paper) {
                        return reject(
                            404,
                            "Examination paper not found."
                        );
                    }


                    const scope = {
                        organizationId,
                        batchId,
                        examinationId,
                        paperId: paper._id,
                    };


                    let doc = await ExamPaperResult.findOne(
                        scope
                    ).session(session);


                    if (write) {

                        // Protect published results

                        if (exam.status !== "scheduled") {
                            return reject(
                                409,
                                "Published examination results cannot be changed."
                            );
                        }


                        // Enforce paper completion

                        if (
                            Date.now() <
                            paper.endAt.getTime()
                        ) {
                            return reject(
                                409,
                                "Marks may be recorded only after the paper ends."
                            );
                        }


                        // Validate complete marks payload

                        const roster = new Set(
                            exam.studentMembershipIds.map(String)
                        );


                        for (const row of payload) {

                            if (!roster.has(row.studentMembershipId)) {
                                return reject(
                                    400,
                                    "Student is not in the examination roster."
                                );
                            }


                            if (
                                row.status === "present" &&
                                row.marks > paper.maxMarks
                            ) {
                                return reject(
                                    400,
                                    "Marks exceed paper maximum."
                                );
                            }
                        }


                        // Coordinate concurrent operations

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


                        // Preserve existing marks

                        const entries = new Map(
                            (doc?.entries ?? []).map(row => [

                                String(row.studentMembershipId),

                                row.toObject(),

                            ])
                        );


                        const now = new Date();


                        // Update requested students only

                        for (const row of payload) {

                            entries.set(
                                row.studentMembershipId,
                                {
                                    ...row,
                                    markedBy: req.user._id,
                                    markedAt: now,
                                }
                            );
                        }


                        // Create paper result if necessary

                        if (!doc) {
                            doc = new ExamPaperResult(scope);
                        }


                        doc.entries = [...entries.values()];

                        await doc.save({ session });
                    }


                    // Return complete roster with marks

                    const records = buildRecords(

                        exam.studentMembershipIds,

                        doc?.entries ?? []

                    );


                    return {

                        status: 200,

                        data: {

                            examination: {

                                _id: exam._id,
                                title: exam.title,
                                status: exam.status,

                            },

                            paper: {

                                _id: paper._id,
                                subject: paper.subject,
                                startAt: paper.startAt,
                                endAt: paper.endAt,
                                maxMarks: paper.maxMarks,

                            },

                            records,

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

        if (error.code === 11000) {
            return fail(
                res,
                409,
                "Concurrent paper marks conflict. Reload and retry."
            );
        }


        console.error(
            "Examination marks error:",
            error.name,
            error.code || ""
        );


        return fail(
            res,
            500,
            "Unable to process examination marks."
        );
    }
}


// ==========================================
// Export controller functions
// ==========================================

const getExamPaperMarks = (req, res) =>
    manageMarks(req, res, false);


const recordExamPaperMarks = (req, res) =>
    manageMarks(req, res, true);


module.exports = {

    getExamPaperMarks,

    recordExamPaperMarks,

};
