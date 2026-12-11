
const mongoose = require("mongoose");

const { ObjectId } = mongoose.Schema.Types;

const enrollmentSchema = new mongoose.Schema({

    organizationId: {
        type: ObjectId,
        ref: "Organization",
        required: true,
        immutable: true,
    },

    batchId: {
        type: ObjectId,
        ref: "Batch",
        required: true,
        immutable: true,
    },

    studentMembershipId: {
        type: ObjectId,
        ref: "Membership",
        required: true,
        immutable: true,
    },

    status: {
        type: String,
        enum: ["active", "withdrawn"],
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

enrollmentSchema.index(
    {
        organizationId: 1,
        batchId: 1,
        studentMembershipId: 1,
    },
    { unique: true }
);

enrollmentSchema.index({
    organizationId: 1,
    batchId: 1,
    status: 1,
});

enrollmentSchema.index({
    organizationId: 1,
    studentMembershipId: 1,
    status: 1,
});

module.exports = mongoose.model(
    "Enrollment",
    enrollmentSchema
);
