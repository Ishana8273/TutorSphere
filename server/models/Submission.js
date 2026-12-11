
const mongoose = require("mongoose");

const { ObjectId } = mongoose.Schema.Types;

const submissionSchema = new mongoose.Schema({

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

    assignmentId: {
        type: ObjectId,
        ref: "Assignment",
        required: true,
        immutable: true,
    },

    studentMembershipId: {
        type: ObjectId,
        ref: "Membership",
        required: true,
        immutable: true,
    },

    answer: {
        type: String,
        required: true,
        trim: true,
        maxlength: 10000,
        immutable: true,
    },

    status: {
        type: String,
        enum: ["submitted", "evaluated"],
        default: "submitted",
        required: true,
    },

    marks: {
        type: Number,
        min: 0,
        max: 1000,
        validate: Number.isInteger,
    },

    feedback: {
        type: String,
        trim: true,
        minlength: 1,
        maxlength: 5000,
    },

    evaluatedBy: {
        type: ObjectId,
        ref: "User",
    },

    evaluatedAt: {
        type: Date,
    },

    submittedAt: {
        type: Date,
        required: true,
        immutable: true,
    },

}, {
    timestamps: true,
    versionKey: false,
});


submissionSchema.index({

    organizationId: 1,
    assignmentId: 1,
    studentMembershipId: 1,

}, {
    unique: true,
});


module.exports = mongoose.model(
    "Submission",
    submissionSchema
);
