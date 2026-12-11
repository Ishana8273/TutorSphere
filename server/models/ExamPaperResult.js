const mongoose = require("mongoose");
const { ObjectId } = mongoose.Schema.Types;

const entrySchema = new mongoose.Schema({

    studentMembershipId: {
        type: ObjectId,
        ref: "Membership",
        required: true,
    },

    status: {
        type: String,
        enum: ["present", "absent"],
        required: true,
    },

    marks: {
        type: Number,
        default: null,
        required: function () {
            return this.status === "present";
        },
        validate: function (value) {
            return this.status === "absent"
                ? value === null
                : Number.isInteger(value) &&
                    value >= 0 &&
                    value <= 1000;
        },
    },

    markedBy: {
        type: ObjectId,
        ref: "User",
        required: true,
    },

    markedAt: {
        type: Date,
        required: true,
    },

}, { _id: false });


const examPaperResultSchema = new mongoose.Schema({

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

    examinationId: {
        type: ObjectId,
        ref: "Examination",
        required: true,
        immutable: true,
    },

    paperId: {
        type: ObjectId,
        required: true,
        immutable: true,
    },

    entries: {
        type: [entrySchema],
        required: true,
        validate: rows =>
            rows.length >= 1 &&
            rows.length <= 500 &&
            new Set(
                rows.map(r => String(r.studentMembershipId))
            ).size === rows.length,
    },

}, {
    timestamps: true,
    versionKey: false,
});


examPaperResultSchema.index({

    organizationId: 1,
    examinationId: 1,
    paperId: 1,

}, {
    unique: true,
});


module.exports = mongoose.model(
    "ExamPaperResult",
    examPaperResultSchema
);