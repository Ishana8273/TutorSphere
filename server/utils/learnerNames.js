const mongoose = require("mongoose");
const Membership = require("../models/Membership");
const User = require("../models/User");

// Call only after authorizing the academic read. Derive IDs from its records,
// never from a client-supplied list of learners. Use the same read transaction.
async function withLearnerNames(rows, organizationId, session) {
    if (!session || !mongoose.isObjectIdOrHexString(organizationId)) {
        throw new Error("Scoped learner lookup requires a tenant and session.");
    }

    const ids = [...new Set(rows.map(row => row.studentMembershipId)
        .filter(id => mongoose.isObjectIdOrHexString(id))
        .map(String))];

    if (!ids.length) {
        return rows.map(row => ({ ...row, studentName: "" }));
    }

    // Historical academic records can include suspended learners. Do not
    // drop them from the roster; keep the existing read scope and student role.
    const members = await Membership.find({
        organizationId,
        _id: { $in: ids },
        roles: "student",
    }).select("_id userId").session(session).lean();

    const userIds = [...new Set(members.map(member => String(member.userId)))];
    const users = userIds.length ? await User.find({
        _id: { $in: userIds },
    }).select("_id firstName lastName").session(session).lean() : [];

    const namesByUser = new Map(users.map(user => [
        String(user._id),
        [user.firstName, user.lastName].filter(Boolean).join(" ").trim(),
    ]));
    const namesByMembership = new Map(members.map(member => [
        String(member._id),
        namesByUser.get(String(member.userId)) || "",
    ]));

    return rows.map(row => ({
        ...row,
        studentName: namesByMembership.get(String(row.studentMembershipId)) || "",
    }));
}

module.exports = { withLearnerNames };
