const mongoose = require("mongoose");
const { lockGuardianApproval } = require("../utils/academicConflict");
const { z } = require("zod");
const { rateLimit } = require("express-rate-limit");
const GuardianRequest = require("../models/GuardianRequest");
const ParentStudentLink = require("../models/ParentStudentLink");
const Membership = require("../models/Membership");
const Organization = require("../models/Organization");
const User = require("../models/User");
const { accountScope } = require("./accountRoleController");
const { updateParentStudentLinkStatus } = require("./parentStudentLinkController");

const objectId = z.string().regex(/^[a-fA-F0-9]{24}$/);
const requestSchema = z.object({
    studentMembershipId: objectId,
    relationship: z.enum(["parent", "guardian"])
}).strict();
const listSchema = z.object({
    view: z.enum(["parent", "student", "admin"]),
    page: z.string().regex(/^[1-9]\d{0,3}$/).default("1").transform(Number)
}).strict();
const decisionSchema = z.discriminatedUnion("action", [
    z.object({ action: z.literal("confirm") }).strict(),
    z.object({ action: z.literal("decline") }).strict(),
    z.object({ action: z.literal("cancel") }).strict(),
    z.object({ action: z.literal("reject") }).strict(),
    z.object({ action: z.literal("approve"), relationshipVerified: z.literal(true) }).strict()
]);
const PAGE_SIZE = 50;
const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
const fail = (status, message) => ({ status, message });
const ok = (data, status = 200) => ({ status, data });
const guardianRequestLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: (_req, res) => {
        res.set("Cache-Control", "no-store");
        return respond(res, fail(429, "Too many connection requests. Try again later."));
    }
});

function respond(res, result) {
    return res.status(result.status).json({
        success: result.status < 400,
        ...(result.message ? { message: result.message } : {}),
        ...(result.data ? { data: result.data } : {})
    });
}

async function execute(res, work) {
    res.set("Cache-Control", "no-store");
    let session;
    try {
        session = await mongoose.startSession();
        const result = await session.withTransaction(() => work(session));
        return respond(res, result);
    } catch (error) {
        if (error.code === 11000 || error.code === "GUARDIAN_CONFLICT") {
            return respond(res, fail(409, "Connection changed or already exists. Reload requests."));
        }
        console.error("Guardian request failed:", error.name);
        return respond(res, fail(500, "Unable to process guardian connection."));
    } finally {
        if (session) await session.endSession().catch(() => {});
    }
}

function conflict() {
    const error = new Error("Guardian connection changed");
    error.code = "GUARDIAN_CONFLICT";
    throw error;
}

async function actor(req, role, session) {
    const { organizationId, membership } = req.tenant;
    const workspace = await Organization.exists({
        _id: organizationId,
        status: "active"
    }).session(session);
    if (!workspace) return null;
    const user = await User.exists({
        ...accountScope(req.user),
        roles: role === "admin" ? "tutor" : role,
        ...(role === "admin" ? {} : { emailVerifiedAt: { $type: "date" } })
    }).session(session);
    if (!user) return null;
    return Membership.findOne({
        _id: membership._id,
        organizationId,
        userId: req.user._id,
        status: "active",
        roles: role
    }).session(session).lean();
}

async function eligible(organizationId, membershipId, role, session) {
    const membership = await Membership.findOne({
        _id: membershipId,
        organizationId,
        roles: role,
        status: "active"
    }).session(session).lean();
    if (!membership) return null;
    const user = await User.findOne({
        _id: membership.userId,
        roles: role,
        accountStatus: "active",
        emailVerifiedAt: { $type: "date" }
    }).select("firstName lastName").session(session).lean();
    return user ? { membership, name: `${user.firstName} ${user.lastName}` } : null;
}

// Return only the fields required by the selected role. No email or account secrets.
async function viewRequest(row, view, session) {
    const result = {
        _id: row._id,
        parentMembershipId: row.parentMembershipId,
        studentMembershipId: row.studentMembershipId,
        relationship: row.relationship,
        status: row.open && row.expiresAt <= new Date() ? "expired" : row.status,
        expiresAt: row.expiresAt,
        createdAt: row.createdAt,
        confirmedAt: row.confirmedAt,
        reviewedAt: row.reviewedAt
    };
    if (view !== "parent") {
        const p = await eligible(row.organizationId, row.parentMembershipId, "parent", session);
        result.parentName = p?.name || "Unavailable guardian";
    }
    if (view === "admin") {
        const s = await eligible(row.organizationId, row.studentMembershipId, "student", session);
        result.studentName = s?.name || "Unavailable student";
    }
    return result;
}

async function createGuardianRequest(req, res) {
    res.set("Cache-Control", "no-store");
    const parsed = requestSchema.safeParse(req.body);
    if (!parsed.success) return respond(res, fail(400, "Invalid connection details."));
    return execute(res, async session => {
        const parent = await actor(req, "parent", session);
        if (!parent) return fail(403, "Active verified parent membership required.");
        const { organizationId } = req.tenant;
        const student = await eligible(organizationId, parsed.data.studentMembershipId, "student", session);
        if (!student || same(student.membership.userId, parent.userId)) {
            return fail(404, "Eligible student unavailable. Check the privately shared ID.");
        }
        const pair = {
            organizationId,
            parentMembershipId: parent._id,
            studentMembershipId: student.membership._id
        };
        if (await ParentStudentLink.exists({ ...pair, status: "active" }).session(session)) {
            return fail(409, "An authorized link already exists.");
        }
        const now = new Date();
        await GuardianRequest.updateMany(
            { ...pair, open: true, expiresAt: { $lte: now } },
            { $set: { status: "expired", open: false, closedAt: now } },
            { session }
        );
        const [row] = await GuardianRequest.create([{
            ...pair,
            relationship: parsed.data.relationship,
            expiresAt: new Date(now.getTime() + 7 * 86400000)
        }], { session });
        return ok({ request: await viewRequest(row, "parent", session) }, 201);
    });
}

async function listGuardianRequests(req, res) {
    res.set("Cache-Control", "no-store");
    const parsed = listSchema.safeParse(req.query);
    if (!parsed.success) return respond(res, fail(400, "Invalid request filters."));
    return execute(res, async session => {
        const { view, page } = parsed.data;
        const member = await actor(req, view, session);
        if (!member) return fail(403, "Active authorized membership required; learners and guardians must verify email.");
        const filter = { organizationId: req.tenant.organizationId };
        if (view === "parent") filter.parentMembershipId = member._id;
        if (view === "student") filter.studentMembershipId = member._id;
        const rows = await GuardianRequest.find(filter)
            .sort({ createdAt: -1, _id: -1 })
            .skip((page - 1) * PAGE_SIZE)
            .limit(PAGE_SIZE + 1).session(session).lean();
        const requests = [];
        for (const row of rows.slice(0, PAGE_SIZE)) {
            requests.push(await viewRequest(row, view, session));
        }
        return ok({
            requests,
            page,
            hasMore: rows.length > PAGE_SIZE,
            ...(view === "student" ? { myStudentMembershipId: member._id } : {})
        });
    });
}

async function decideGuardianRequest(req, res) {
    res.set("Cache-Control", "no-store");
    const parsed = decisionSchema.safeParse(req.body);
    if (!parsed.success || !objectId.safeParse(req.params.requestId).success) {
        return respond(res, fail(400, "Invalid request decision."));
    }
    const { action } = parsed.data;
    const role = action === "cancel" ? "parent" :
        ["confirm", "decline"].includes(action) ? "student" : "admin";
    return execute(res, async session => {
        const member = await actor(req, role, session);
        if (!member) return fail(403, "Active authorized membership required.");
        const now = new Date();
        const scope = {
            _id: req.params.requestId,
            organizationId: req.tenant.organizationId,
            open: true,
            expiresAt: { $gt: now }
        };
        if (role === "parent") scope.parentMembershipId = member._id;
        if (role === "student") scope.studentMembershipId = member._id;
        const row = await GuardianRequest.findOne(scope).session(session).lean();
        if (!row) return fail(404, "Request unavailable.");
        if (action === "confirm" && row.status !== "pending") {
            return fail(409, "Only pending requests can be confirmed.");
        }
        if (action === "approve" && row.status !== "confirmed") {
            return fail(409, "Student confirmation is required first.");
        }
        const pair = {
            organizationId: row.organizationId,
            parentMembershipId: row.parentMembershipId,
            studentMembershipId: row.studentMembershipId
        };
        if (["confirm", "approve", "reject"].includes(action)) {
            const parent = await eligible(row.organizationId, row.parentMembershipId, "parent", session);
            const student = await eligible(row.organizationId, row.studentMembershipId, "student", session);
            if (!parent || !student || same(parent.membership.userId, student.membership.userId)) {
                return fail(409, "Guardian or student is no longer eligible.");
            }
            if (role === "admin" && (
                same(parent.membership.userId, member.userId) ||
                same(student.membership.userId, member.userId)
            )) return fail(403, "An independent administrator must review this request.");
        }
        const status = {
            confirm: "confirmed", decline: "declined", cancel: "cancelled",
            reject: "rejected", approve: "approved"
        }[action];
        const changes = { status, open: action === "confirm" };
        if (action === "confirm") changes.confirmedAt = now;
        else changes.closedAt = now;
        if (role === "admin") {
            changes.reviewedBy = member.userId;
            changes.reviewedAt = now;
        }
        if (action === "approve") {
            const existing = await ParentStudentLink.findOne(pair).session(session).lean();
            if (existing?.status === "active") return fail(409, "An authorized link already exists.");
            if (!await lockGuardianApproval(pair, session)) {
                return fail(409, "Guardian membership changed. Reload requests.");
            }
            if (existing) {
                const link = await ParentStudentLink.findOneAndUpdate(
                    { ...pair, _id: existing._id, status: "revoked" },
                    { $set: { status: "active", relationship: row.relationship } },
                    { returnDocument: "after", runValidators: true, session }
                );
                if (!link) conflict();
                changes.linkId = link._id;
            } else {
                const [link] = await ParentStudentLink.create([{
                    ...pair,
                    relationship: row.relationship,
                    createdBy: member.userId
                }], { session });
                changes.linkId = link._id;
            }
        }
        const updated = await GuardianRequest.findOneAndUpdate(
            { ...scope, status: row.status, expiresAt: { $gt: new Date() } },
            { $set: changes },
            { returnDocument: "after", runValidators: true, session }
        );
        if (!updated) conflict(); // Roll back any link creation/restoration.
        return ok({ request: await viewRequest(updated, role, session) });
    });
}

// Preserve existing links and revocation, but prevent direct approval/restoration bypasses.
function blockDirectGuardianLink(_req, res) {
    res.set("Cache-Control", "no-store");
    return respond(res, fail(403, "Use the guardian request and independent approval workflow."));
}

function revokeGuardianLink(req, res) {
    if (req.body?.status !== "revoked") return blockDirectGuardianLink(req, res);
    return updateParentStudentLinkStatus(req, res);
}

module.exports = {
    guardianRequestLimit,
    createGuardianRequest,
    listGuardianRequests,
    decideGuardianRequest,
    blockDirectGuardianLink,
    revokeGuardianLink
};
