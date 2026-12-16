const mongoose = require("mongoose");
const Batch = require("../models/Batch");
const Course = require("../models/Course");
const Assignment = require("../models/Assignment");
const Examination = require("../models/Examination");
const Membership = require("../models/Membership");
const User = require("../models/User");

const PAGE_SIZE = 50;
const fail = (res, status, message) =>
    res.status(status).json({ success: false, message });

async function readTeaching(req, res, kind) {
    res.set("Cache-Control", "no-store");
    const page = req.query.page ?? "1";
    const { batchId } = req.params;

    if (
        Object.keys(req.query).some(key => key !== "page") ||
        typeof page !== "string" ||
        !/^[1-9]\d{0,3}$/.test(page) ||
        (kind !== "batches" && !mongoose.isObjectIdOrHexString(batchId))
    ) {
        return fail(res, 400, "Invalid teaching catalogue query.");
    }

    try {
        const result = await mongoose.connection.transaction(async session => {
            const organizationId = req.tenant.organizationId;
            const tutorMembershipId = req.tenant.membership._id;
            const member = await Membership.exists({
                _id: tutorMembershipId,
                organizationId,
                userId: req.user._id,
                status: "active",
                roles: "tutor"
            }).session(session);

            const user = member && await User.exists({
                _id: req.user._id,
                accountStatus: "active",
                roles: "tutor"
            }).session(session);

            if (!user) {
                return { status: 403, message: "Teaching access denied." };
            }

            const scope = {
                organizationId,
                tutorMembershipId,
                status: "active"
            };
            const offset = (Number(page) - 1) * PAGE_SIZE;
            let rows;

            if (kind === "batches") {
                rows = await Batch.find(scope)
                    .select("name code courseId days startTime endTime timeZone capacity activeEnrollmentCount")
                    .sort({ _id: 1 })
                    .skip(offset)
                    .limit(PAGE_SIZE + 1)
                    .session(session)
                    .lean();

                const courses = await Course.find({
                    organizationId,
                    _id: { $in: rows.slice(0, PAGE_SIZE).map(b => b.courseId) }
                }).select("name code").session(session).lean();

                const byId = new Map(courses.map(c => [String(c._id), c]));
                rows = rows.map(batch => ({
                    ...batch,
                    courseName: byId.get(String(batch.courseId))?.name ?? null
                }));
            } else {
                const batch = await Batch.exists({ ...scope, _id: batchId })
                    .session(session);

                if (!batch) {
                    return { status: 404, message: "Assigned batch not found." };
                }

                const filter = { organizationId, batchId };

                if (kind === "assignments") {
                    rows = await Assignment.find({ ...filter, status: "published" })
                        .select("title maxMarks dueAt status")
                        .sort({ createdAt: -1, _id: -1 })
                        .skip(offset)
                        .limit(PAGE_SIZE + 1)
                        .session(session)
                        .lean();
                } else {
                    rows = await Examination.find({
                        ...filter,
                        status: { $in: ["scheduled", "results_published"] }
                    })
                        .select("title status papers._id papers.subject papers.startAt papers.endAt papers.maxMarks")
                        .sort({ createdAt: -1, _id: -1 })
                        .skip(offset)
                        .limit(PAGE_SIZE + 1)
                        .session(session)
                        .lean();
                }
            }

            return {
                status: 200,
                data: {
                    [kind]: rows.slice(0, PAGE_SIZE),
                    page: Number(page),
                    hasMore: rows.length > PAGE_SIZE
                }
            };
        }, { readConcern: { level: "snapshot" } });

        if (result.status !== 200) {
            return fail(res, result.status, result.message);
        }

        return res.status(200).json({ success: true, data: result.data });
    } catch (error) {
        console.error("Teaching catalogue error:", error.name, error.code || "");
        return fail(res, 500, "Unable to retrieve teaching catalogue.");
    }
}

exports.getMyTeachingBatches = (req, res) => readTeaching(req, res, "batches");
exports.getMyTeachingAssignments = (req, res) => readTeaching(req, res, "assignments");
exports.getMyTeachingExaminations = (req, res) => readTeaching(req, res, "examinations");
