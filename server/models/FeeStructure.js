
const mongoose = require("mongoose");

const { ObjectId } = mongoose.Schema.Types;

const componentSchema = new mongoose.Schema({

    name: {
        type: String,
        required: true,
        trim: true,
        minlength: 2,
        maxlength: 100,
    },

    amountPaise: {
        type: Number,
        required: true,
        min: 1,
        max: 10000000,
        validate: Number.isInteger,
    },

}, { _id: false });

const feeStructureSchema = new mongoose.Schema({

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

    name: {
        type: String,
        required: true,
        trim: true,
        minlength: 3,
        maxlength: 120,
    },

    code: {
        type: String,
        required: true,
        trim: true,
        uppercase: true,
        match: /^[A-Z0-9][A-Z0-9_-]{1,19}$/,
    },

    frequency: {
        type: String,
        enum: ["one_time", "monthly"],
        required: true,
    },

    currency: {
        type: String,
        enum: ["INR"],
        default: "INR",
        required: true,
        immutable: true,
    },

    components: {
        type: [componentSchema],
        required: true,

        validate: rows =>
            rows.length >= 1 &&
            rows.length <= 20 &&

            new Set(
                rows.map(r => r.name?.toLowerCase())
            ).size === rows.length &&

            rows.reduce(
                (sum, r) => sum + r.amountPaise,
                0
            ) <= 100000000,
    },

    status: {
        type: String,
        enum: ["draft", "active", "archived"],
        default: "draft",
        required: true,
    },

    createdBy: {
        type: ObjectId,
        ref: "User",
        required: true,
        immutable: true,
    },

    activatedAt: Date,

    activatedBy: {
        type: ObjectId,
        ref: "User",
    },

    archivedAt: Date,

    archivedBy: {
        type: ObjectId,
        ref: "User",
    },

}, {
    timestamps: true,
    versionKey: false,
});

feeStructureSchema.index({
    organizationId: 1,
    code: 1,
}, {
    unique: true,
});

feeStructureSchema.index({
    organizationId: 1,
    batchId: 1,
    createdAt: -1,
    _id: -1,
});

feeStructureSchema.index({
    organizationId: 1,
    batchId: 1,
    status: 1,
});

module.exports = mongoose.model(
    "FeeStructure",
    feeStructureSchema
);