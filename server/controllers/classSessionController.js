const mongoose = require("mongoose");
const { withLearnerNames } = require("../utils/learnerNames");
const Batch = require("../models/Batch");
const Course = require("../models/Course");
const Enrollment = require("../models/Enrollment");
const Membership = require("../models/Membership");
const User = require("../models/User");
const ClassSession = require("../models/ClassSession");
const { createClassSessionSchema } = require("../validators/classSessionValidator");

const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const validId = id => mongoose.isObjectIdOrHexString(id);
const fail = (res, status, message) => res.status(status).json({ success: false, message });
const scope = req => ({ organizationId: req.tenant.organizationId, batchId: req.params.batchId });
const batchScope = req => ({ organizationId: req.tenant.organizationId, _id: req.params.batchId });

const handleError = (res, error) => {
    if (error.code === 11000) return fail(res, 409, "Session already exists for this date.");
    console.error("Class session error:", error.name, error.code || "");
    return fail(res, 500, "Unable to process class session request.");
};

const createClassSession = async (req, res) => {
    if (!validId(req.params.batchId)) return fail(res, 400, "Invalid batch ID.");
    const parsed = createClassSessionSchema.safeParse(req.body);
    if (!parsed.success) return fail(res, 400, "Invalid session date.");
    const { date } = parsed.data;
    const day = DAYS[new Date(date + "T00:00:00.000Z").getUTCDay()];
    try {
        const result = await mongoose.connection.transaction(async session => {
            const filter = { ...batchScope(req), status: "active" };
            const batch = await Batch.findOne(filter).session(session).lean();
            if (!batch) return { status: 404, message: "Active batch not found." };
            if (!await Course.exists({ _id: batch.courseId, organizationId: batch.organizationId, status: "active" }).session(session)) {
                return { status: 409, message: "Parent course is not active." };
            }
            if (!batch.days.includes(day)) return { status: 400, message: "Date is not a scheduled class day." };
            if (await ClassSession.exists({ ...scope(req), date }).session(session)) {
                return { status: 409, message: "Session already exists for this date." };
            }
            const enrollments = await Enrollment.find({ ...scope(req), status: "active" })
                .select("studentMembershipId").session(session).lean();
            const members = await Membership.find({
                organizationId: batch.organizationId,
                _id: { $in: enrollments.map(e => e.studentMembershipId) },
                roles: "student", status: "active",
            }).select("userId").session(session).lean();
            const users = await User.find({
                _id: { $in: members.map(m => m.userId) },
                roles: "student", accountStatus: "active",
            }).select("_id").session(session).lean();
            const eligible = new Set(users.map(u => String(u._id)));
            const roster = members.filter(m => eligible.has(String(m.userId)))
                .map(m => ({ studentMembershipId: m._id, status: "unmarked" }));
            if (!roster.length) return { status: 409, message: "No eligible enrolled students." };

            // Coordinate with enrollment, schedule and batch-status writes.
            const lock = await Batch.updateOne(filter, { $inc: { sessionRevision: 1 } },
                { session, timestamps: false });
            if (lock.matchedCount !== 1) return { status: 409, message: "Batch unavailable." };

            const classSession = new ClassSession({
                ...scope(req), date, startTime: batch.startTime,
                endTime: batch.endTime, timeZone: batch.timeZone,
                roster, createdBy: req.user._id,
            });
            await classSession.save({ session });
            return { status: 201, classSession };
        });
        if (result.status !== 201) return fail(res, result.status, result.message);
        return res.status(201).json({ success: true, data: { classSession: result.classSession } });
    } catch (error) { return handleError(res, error); }
};

const getClassSessions = async (req, res) => {
    if (!validId(req.params.batchId)) return fail(res, 400, "Invalid batch ID.");
    const month = req.query.month;
    if (typeof month !== "string" || !/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month)) {
        return fail(res, 400, "Use month=YYYY-MM.");
    }
    try {
        if (!await Batch.exists(batchScope(req))) return fail(res, 404, "Batch not found.");
        const sessions = await ClassSession.find({
            ...scope(req), date: { $gte: month + "-01", $lte: month + "-31" },
        }).select("date startTime endTime timeZone status").sort({ date: 1 }).lean();
        return res.status(200).json({ success: true, data: { sessions } });
    } catch (error) { return handleError(res, error); }
};

const getClassSessionDetails = async (req, res) => {
    if (!validId(req.params.batchId) || !validId(req.params.sessionId)) {
        return fail(res, 400, "Invalid batch or session ID.");
    }

    res.set("Cache-Control", "no-store");
    try {
        const result = await mongoose.connection.transaction(async session => {
            const organizationId = req.tenant.organizationId;
            const batch = await Batch.findOne(batchScope(req)).session(session).lean();
            if (!batch) return { status: 404, message: "Batch not found." };

            // Revalidate staff and assignment in the same snapshot as the names.
            // Existing route middleware remains required.
            const member = await Membership.findOne({
                _id: req.tenant.membership._id,
                organizationId,
                userId: req.user._id,
                status: "active",
            }).select("roles userId").session(session).lean();
            const user = member ? await User.findOne({
                _id: member.userId,
                accountStatus: "active",
            }).select("roles").session(session).lean() : null;

            const allowed = member && user && (member.roles.includes("admin") || (
                batch.status === "active" && member.roles.includes("tutor") &&
                user.roles.includes("tutor") &&
                String(batch.tutorMembershipId) === String(member._id)
            ));
            if (!allowed) return { status: 403, message: "Batch attendance access denied." };

            const classSession = await ClassSession.findOne({
                ...scope(req), _id: req.params.sessionId,
            }).session(session).lean();
            if (!classSession) return { status: 404, message: "Session not found." };

            const roster = await withLearnerNames(classSession.roster, organizationId, session);
            return { status: 200, classSession: { ...classSession, roster } };
        }, { readConcern: { level: "snapshot" } });

        if (result.status !== 200) return fail(res, result.status, result.message);
        return res.status(200).json({ success: true, data: { classSession: result.classSession } });
    } catch (error) { return handleError(res, error); }
};

module.exports = { createClassSession, getClassSessions, getClassSessionDetails };
