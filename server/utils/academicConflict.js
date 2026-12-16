const mongoose = require("mongoose");
const Membership = require("../models/Membership");
const ParentStudentLink = require("../models/ParentStudentLink");
const User = require("../models/User");

const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
const conflictMessage = "Conflict of interest: an independent educator must handle this learner's assessment or attendance.";

// Called inside the same transaction as the academic write.
// The membership revision is shared with guardian approval. A concurrent
// approval and academic write cannot both commit against an old snapshot.
async function guardAcademicWrite(req, batch, studentIds, session, adminOnly = false) {
    if (!session || !Array.isArray(studentIds) || studentIds.length === 0 ||
        !studentIds.every(id => mongoose.isObjectIdOrHexString(id))) {
        throw new Error("Invalid academic conflict check scope.");
    }

    const organizationId = req.tenant.organizationId;
    const membershipId = req.tenant.membership._id;
    if (!same(batch.organizationId, organizationId)) {
        return { status: 403, message: "Academic access denied." };
    }

    const allowedRoles = ["admin"];
    if (!adminOnly && batch.status === "active" &&
        same(batch.tutorMembershipId, membershipId)) {
        allowedRoles.push("tutor");
    }

    const scope = {
        _id: membershipId,
        organizationId,
        userId: req.user._id,
        status: "active",
        roles: { $in: allowedRoles }
    };
    const version = req.user.authVersion ?? 0;
    const userScope = {
        _id: req.user._id,
        accountStatus: "active",
        roles: "tutor",
        ...(version === 0 ? {
            $or: [
                { authVersion: 0 },
                { authVersion: { $exists: false } }
            ]
        } : { authVersion: version })
    };

    if (!await Membership.exists(scope).session(session) ||
        !await User.exists(userScope).session(session)) {
        return { status: 403, message: "Current academic authorization required." };
    }

    // Stable membership IDs bind the conflict to the account in this tenant,
    // not the UI-selected role. Keep revoked historical links in the check.
    if (studentIds.some(id => same(id, membershipId)) ||
        await ParentStudentLink.exists({
            organizationId,
            parentMembershipId: membershipId,
            studentMembershipId: { $in: studentIds }
        }).session(session)) {
        return { status: 403, message: conflictMessage };
    }

    const lock = await Membership.updateOne(
        scope,
        { $inc: { academicConflictRevision: 1 } },
        { session, timestamps: false }
    );
    if (lock.matchedCount !== 1) {
        return { status: 403, message: "Academic authorization changed. Reload and try again." };
    }
    return null;
}

// Serialize activation/restoration with writes performed by this guardian.
// No role or relationship is granted by this helper itself.
async function lockGuardianApproval(pair, session) {
    if (!session) throw new Error("Guardian approval requires a transaction.");
    const lock = await Membership.updateOne(
        {
            _id: pair.parentMembershipId,
            organizationId: pair.organizationId,
            roles: "parent",
            status: "active"
        },
        { $inc: { academicConflictRevision: 1 } },
        { session, timestamps: false }
    );
    return lock.matchedCount === 1;
}

module.exports = { guardAcademicWrite, lockGuardianApproval };
