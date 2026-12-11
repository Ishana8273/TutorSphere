const mongoose = require("mongoose");
const { ObjectId } = mongoose.Schema.Types;

const paperSchema = new mongoose.Schema({

    subject: {
        type: String,
        required: true,
        trim: true,
        minlength: 2,
        maxlength: 100,
    },

    startAt: {
        type: Date,
        required: true,
    },

    endAt: {
        type: Date,
        required: true,
        validate: function (value) {
            return value > this.startAt;
        },
    },

    maxMarks: {
        type: Number,
        required: true,
        min: 1,
        max: 1000,
        validate: Number.isInteger,
    },

});


const examinationSchema = new mongoose.Schema({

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

    papers: {
        type: [paperSchema],
        required: true,
        validate: rows =>
            rows.length >= 1 && rows.length <= 20,
    },

    status: {
        type: String,
        enum: [
            "draft",
            "scheduled",
            "results_published",
        ],
        default: "draft",
        required: true,
    },

    studentMembershipIds: {
        type: [{ type: ObjectId, ref: "Membership" }],
        default: [],
        validate: ids =>
            ids.length <= 500 &&
            new Set(ids.map(String)).size === ids.length,
    },

    scheduledAt: Date,

    scheduledBy: {
        type: ObjectId,
        ref: "User",
    },

    resultsPublishedAt: {
    type: Date,
},

resultsPublishedBy: {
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


examinationSchema.index({
    organizationId: 1,
    batchId: 1,
    createdAt: -1,
    _id: -1,
});


examinationSchema.index({
    organizationId: 1,
    batchId: 1,
    status: 1,
});

examinationSchema.index({
    organizationId: 1,
    studentMembershipIds: 1,
    scheduledAt: -1,
    _id: -1,
});


module.exports = mongoose.model(
    "Examination",
    examinationSchema
);