
const mongoose = require("mongoose");
const { ObjectId } = mongoose.Schema.Types;

const linkSchema = new mongoose.Schema({

    organizationId: {
        type: ObjectId,
        ref: "Organization",
        required: true,
        immutable: true,
    },

    parentMembershipId: {
        type: ObjectId,
        ref: "Membership",
        required: true,
        immutable: true,
    },

    studentMembershipId: {
        type: ObjectId,
        ref: "Membership",
        required: true,
        immutable: true,
    },

    relationship: {
        type: String,
        enum: ["parent", "guardian"],
        required: true,
    },

    status: {
        type: String,
        enum: ["active", "revoked"],
        default: "active",
        required: true,
    },

    createdBy: {
        type: ObjectId,
        ref: "User",
        required: true,
        immutable: true,
    },

}, {
    timestamps: true,
    versionKey: false,
});

linkSchema.index({
    organizationId: 1,
    parentMembershipId: 1,
    studentMembershipId: 1,
}, { unique: true });

linkSchema.index({
    organizationId: 1,
    parentMembershipId: 1,
    status: 1,
});

linkSchema.index({
    organizationId: 1,
    studentMembershipId: 1,
    status: 1,
});

module.exports = mongoose.model(
    "ParentStudentLink",
    linkSchema
);