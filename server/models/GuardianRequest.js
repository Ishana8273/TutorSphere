const mongoose = require("mongoose");
const { ObjectId } = mongoose.Schema.Types;

const member = () => ({
    type: ObjectId,
    ref: "Membership",
    required: true,
    immutable: true
});

const schema = new mongoose.Schema({
    organizationId: {
        type: ObjectId,
        ref: "Organization",
        required: true,
        immutable: true
    },
    parentMembershipId: member(),
    studentMembershipId: member(),
    relationship: {
        type: String,
        enum: ["parent", "guardian"],
        required: true,
        immutable: true
    },
    status: {
        type: String,
        enum: ["pending", "confirmed", "approved", "declined", "rejected", "cancelled", "expired"],
        default: "pending",
        required: true
    },
    open: { type: Boolean, default: true, required: true },
    expiresAt: { type: Date, required: true, immutable: true },
    confirmedAt: Date,
    reviewedAt: Date,
    reviewedBy: { type: ObjectId, ref: "User" },
    closedAt: Date,
    linkId: { type: ObjectId, ref: "ParentStudentLink" }
}, { timestamps: true, versionKey: false });

schema.index({
    organizationId: 1,
    parentMembershipId: 1,
    studentMembershipId: 1
}, { unique: true, partialFilterExpression: { open: true } });

for (const field of ["parentMembershipId", "studentMembershipId"]) {
    schema.index({ organizationId: 1, [field]: 1, createdAt: -1, _id: -1 });
}
schema.index({ organizationId: 1, createdAt: -1, _id: -1 });

module.exports = mongoose.model("GuardianRequest", schema);
