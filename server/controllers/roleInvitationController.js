const mongoose = require("mongoose");
const Invitation = require("../models/Invitation");
const Membership = require("../models/Membership");
const Organization = require("../models/Organization");
const User = require("../models/User");
const { createInvitationSchema } = require("../validators/invitationValidator");
const { accountScope } = require("./accountRoleController");

const roles = new Set(["student", "tutor", "parent"]);
const sameId = (a, b) => String(a) === String(b);
const failure = (status, message) => ({ status, message });

function compatible(existing, role) {
    const combined = new Set([...existing, role]);
    return !(combined.has("student") && (
        combined.has("admin") || combined.has("tutor") || combined.has("parent")
    ));
}

function membershipProblem(membership, role) {
    if (!membership) return null;
    if (membership.status !== "active") {
        return failure(409, "Restore the suspended membership separately.");
    }
    if (membership.roles.includes(role)) {
        return failure(409, "Membership already has this role.");
    }
    if (!compatible(membership.roles, role)) {
        return failure(409, "These roles cannot be combined in the same workspace.");
    }
    return null;
}

async function transaction(work) {
    const session = await mongoose.startSession();
    try {
        return await session.withTransaction(() => work(session));
    } finally {
        await session.endSession().catch(() => {});
    }
}

function respond(res, result) {
    return res.status(result.status).json({
        success: result.status < 400,
        message: result.message,
        ...(result.data ? { data: result.data } : {})
    });
}

function unexpected(res, error) {
    if (error.code === 11000 || error.code === "ROLE_CONFLICT") {
        return respond(res, failure(409, "A conflicting invitation or membership already exists."));
    }
    console.error("Role invitation operation failed:", error.name);
    return respond(res, failure(500, "Unable to process invitation."));
}

// Read the current workspace type from the database, not the client.
async function activeWorkspace(organizationId, session) {
    return Organization.findOne({
        _id: organizationId,
        type: { $in: ["solo", "institute"] },
        status: "active"
    }).select("type").session(session);
}

function permitsInvitation(type, role) {
    return roles.has(role) && (
        type === "institute" ||
        (type === "solo" && ["student", "parent"].includes(role))
    );
}

async function activeAdministrator(organizationId, userId, session) {
    const user = await User.exists({
        _id: userId,
        accountStatus: "active",
        roles: "tutor"
    }).session(session);
    if (!user) return false;
    return Membership.exists({
        organizationId,
        userId,
        roles: "admin",
        status: "active"
    }).session(session);
}

async function createRoleInvitation(req, res) {
    res.set("Cache-Control", "no-store");
    const parsed = createInvitationSchema.safeParse(req.body);
    if (!parsed.success || !roles.has(parsed.data.role)) {
        return respond(res, failure(400, "Invalid invitation details."));
    }
    const { email, role } = parsed.data;
    const { organizationId } = req.tenant;

    try {
        const result = await transaction(async session => {
            const workspace = await activeWorkspace(organizationId, session);
            if (!workspace) {
                return failure(404, "Workspace unavailable.");
            }
            if (!await User.exists(accountScope(req.user)).session(session)) {
                return failure(401, "Account access changed. Sign in again.");
            }
            if (!await activeAdministrator(organizationId, req.user._id, session)) {
                return failure(403, "Administrator authorization required.");
            }
            if (!permitsInvitation(workspace.type, role)) {
                return failure(403, "Independent teaching workspaces can invite students and parents only.");
            }
            const user = await User.findOne({
                email,
                accountStatus: "active",
                roles: role
            }).select("_id").session(session);
            if (!user) return failure(404, "Eligible active account not found.");
            if (sameId(user._id, req.user._id)) {
                return failure(403, "An independent administrator must issue this invitation.");
            }
            const scope = { organizationId, userId: user._id };
            const existing = await Membership.findOne(scope).session(session);
            const problem = membershipProblem(existing, role);
            if (problem) return problem;

            const now = new Date();
            const inviteScope = { organizationId, invitedUserId: user._id };
            await Invitation.updateMany(
                { ...inviteScope, status: "pending", expiresAt: { $lte: now } },
                { $set: { status: "expired" } },
                { session }
            );
            const [invitation] = await Invitation.create([{
                ...inviteScope,
                invitedBy: req.user._id,
                role,
                expiresAt: new Date(now.getTime() + 7 * 86400000)
            }], { session });
            return {
                status: 201,
                message: "Invitation created successfully.",
                data: { invitation }
            };
        });
        return respond(res, result);
    } catch (error) {
        return unexpected(res, error);
    }
}

async function acceptRoleInvitation(req, res) {
    res.set("Cache-Control", "no-store");
    const { invitationId } = req.params;
    if (!mongoose.isObjectIdOrHexString(invitationId)) {
        return respond(res, failure(400, "Invalid invitation ID."));
    }
    const userId = req.user._id;
    try {
        const result = await transaction(async session => {
            const filter = {
                _id: invitationId,
                invitedUserId: userId,
                status: "pending",
                expiresAt: { $gt: new Date() }
            };
            const invitation = await Invitation.findOne(filter).session(session);
            if (!invitation || !roles.has(invitation.role)) {
                return failure(404, "Invitation not found or unavailable.");
            }
            const { organizationId, role, invitedBy } = invitation;
            const workspace = await activeWorkspace(organizationId, session);
            if (!workspace) {
                return failure(404, "Invitation not found or unavailable.");
            }
            if (!permitsInvitation(workspace.type, role)) {
                return failure(403, "This role is not available in the workspace.");
            }
            if (sameId(userId, invitedBy) ||
                !await activeAdministrator(organizationId, invitedBy, session)) {
                return failure(403, "An independent active administrator must authorize this role.");
            }
            if (!await User.exists(accountScope(req.user)).session(session)) {
                return failure(401, "Account access changed. Sign in again.");
            }
            if (!await User.exists({ ...accountScope(req.user), roles: role }).session(session)) {
                return failure(403, "Account is not eligible for this invitation.");
            }

            const scope = { organizationId, userId };
            const existing = await Membership.findOne(scope).session(session);
            const problem = membershipProblem(existing, role);
            if (problem) return problem;

            // Consume the invitation and change membership in one transaction.
            const accepted = await Invitation.findOneAndUpdate(
                { ...filter, expiresAt: { $gt: new Date() } },
                { $set: { status: "accepted" } },
                { returnDocument: "after", runValidators: true, session }
            );
            if (!accepted) return failure(404, "Invitation not found or unavailable.");

            let membership;
            if (existing) {
                membership = await Membership.findOneAndUpdate(
                    { ...scope, _id: existing._id, status: "active", roles: existing.roles },
                    { $addToSet: { roles: role } },
                    { returnDocument: "after", runValidators: true, session }
                );
                if (!membership) {
                    // Throw to roll back invitation consumption as well.
                    const conflict = new Error("Membership changed");
                    conflict.code = "ROLE_CONFLICT";
                    throw conflict;
                }
            } else {
                [membership] = await Membership.create([{
                    ...scope,
                    roles: [role],
                    status: "active"
                }], { session });
            }
            return {
                status: 200,
                message: "Invitation accepted successfully.",
                data: { invitation: accepted, membership }
            };
        });
        return respond(res, result);
    } catch (error) {
        return unexpected(res, error);
    }
}

module.exports = { createRoleInvitation, acceptRoleInvitation };
