const mongoose = require("mongoose");
const { ObjectId } = mongoose.Schema.Types;

const monthPattern = /^[1-9]\d{3}-(0[1-9]|1[0-2])$/;

const {
    validDate,
    validTerms
} = require("../utils/invoiceTerms");


const componentSchema = new mongoose.Schema({

    name: {
        type: String,
        required: true,
        trim: true,
        minlength: 2,
        maxlength: 100
    },

    amountPaise: {
        type: Number,
        required: true,
        min: 1,
        max: 10000000,
        validate: Number.isInteger
    },

}, { _id: false });


const installmentSchema = new mongoose.Schema({

    dueDate: {
        type: String,
        required: true,
        validate: validDate
    },

    amountPaise: {
        type: Number,
        required: true,
        min: 1,
        max: 100000000,
        validate: Number.isInteger
    },

}, { _id: false });


const termsSchema = new mongoose.Schema({

    discountAmountPaise: {
        type: Number,
        required: true,
        min: 0,
        max: 99999999,
        validate: Number.isInteger
    },

    discountReason: {
        type: String,
        trim: true,
        default: null,
        maxlength: 500
    },

    installments: {
        type: [installmentSchema],
        required: true,
        default: []
    },

    configuredAt: {
        type: Date,
        required: true
    },

    configuredBy: {
        type: ObjectId,
        ref: "User",
        required: true
    },

}, { _id: false });


const invoiceSchema = new mongoose.Schema({

    organizationId: {
        type: ObjectId,
        ref: "Organization",
        required: true,
        immutable: true
    },

    batchId: {
        type: ObjectId,
        ref: "Batch",
        required: true,
        immutable: true
    },

    studentMembershipId: {
        type: ObjectId,
        ref: "Membership",
        required: true,
        immutable: true
    },

    feeStructureId: {
        type: ObjectId,
        ref: "FeeStructure",
        required: true,
        immutable: true
    },

    feeName: {
        type: String,
        required: true,
        maxlength: 120,
        immutable: true
    },

    feeCode: {
        type: String,
        required: true,
        match: /^[A-Z0-9][A-Z0-9_-]{1,19}$/,
        immutable: true
    },

    frequency: {
        type: String,
        enum: ["monthly", "one_time"],
        required: true,
        immutable: true
    },

    currency: {
        type: String,
        enum: ["INR"],
        default: "INR",
        required: true,
        immutable: true
    },

    billingKey: {
        type: String,
        required: true,
        immutable: true,

        validate: function (v) {
            return this.frequency === "monthly"
                ? monthPattern.test(v)
                : v === "once";
        },
    },

    dueDate: {
        type: String,
        required: true,
        immutable: true,

        validate: function (v) {
            return validDate(v) &&
                (
                    this.frequency !== "monthly" ||
                    v >= this.billingKey + "-01"
                );
        },
    },

    components: {
        type: [componentSchema],
        required: true,
        immutable: true,

        validate: rows =>
            rows.length >= 1 &&
            rows.length <= 20 &&
            new Set(
                rows.map(r => r.name?.toLowerCase())
            ).size === rows.length,
    },

    totalAmountPaise: {
        type: Number,
        required: true,
        min: 1,
        max: 100000000,
        immutable: true,

        validate: function (v) {
            return Number.isInteger(v) &&
                v === this.components.reduce(
                    (sum, c) => sum + c.amountPaise,
                    0
                );
        },
    },

    terms: {
        type: termsSchema,
        default: undefined,

        validate: function (v) {
            return validTerms(this, v);
        }
    },

    amountPaidPaise: {
        type: Number,
        required: true,
        default: 0,
        min: 0,

        validate: function (v) {
            return Number.isInteger(v) &&
                v <= this.totalAmountPaise -
                    (this.terms?.discountAmountPaise ?? 0);
        },
    },

    issuedBy: {
        type: ObjectId,
        ref: "User",
        required: true,
        immutable: true
    },

    issuedAt: {
        type: Date,
        required: true,
        immutable: true
    },

}, {
    timestamps: true,
    versionKey: false
});


invoiceSchema.index({

    organizationId: 1,
    feeStructureId: 1,
    studentMembershipId: 1,
    billingKey: 1

}, { unique: true });


invoiceSchema.index({

    organizationId: 1,
    batchId: 1,
    issuedAt: -1,
    _id: -1

});


invoiceSchema.index({

    organizationId: 1,
    studentMembershipId: 1,
    issuedAt: -1,
    _id: -1

});


module.exports = mongoose.model("Invoice", invoiceSchema);