
const mongoose = require("mongoose");
const { ObjectId } = mongoose.Schema.Types;

const assignmentSchema = new mongoose.Schema({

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

    title: {
        type: String,
        required: true,
        trim: true,
        minlength: 3,
        maxlength: 120,
    },

    instructions: {
        type: String,
        required: true,
        trim: true,
        minlength: 1,
        maxlength: 10000,
    },

    maxMarks: {
        type: Number,
        required: true,
        min: 1,
        max: 1000,
        validate: Number.isInteger,
    },

    dueAt: {
        type: Date,
        required: true,
    },

    status: {
        type: String,
        enum: ["draft", "published"],
        default: "draft",
        required: true,
    },

    studentMembershipIds: {
        type: [{ type: ObjectId, ref: "Membership" }],
        default: [],
        validate: ids => ids.length <= 500 &&
            new Set(ids.map(String)).size === ids.length,
    },

    publishedAt: {
        type: Date,
    },

    publishedBy: {
        type: ObjectId,
        ref: "User",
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


assignmentSchema.index({
    organizationId: 1,
    batchId: 1,
    createdAt: -1,
    _id: -1,
});


assignmentSchema.index({
    organizationId: 1,
    studentMembershipIds: 1,
    status: 1,
    dueAt: 1,
});


module.exports = mongoose.model(
    "Assignment",
    assignmentSchema
);
