
const mongoose = require("mongoose");

const { ObjectId } = mongoose.Schema.Types;


const paymentSchema = new mongoose.Schema({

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

    invoiceId: {
        type: ObjectId,
        ref: "Invoice",
        required: true,
        immutable: true
    },

    studentMembershipId: {
        type: ObjectId,
        ref: "Membership",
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

    amountPaise: {
        type: Number,
        required: true,
        min: 1,
        max: 100000000,
        validate: Number.isSafeInteger,
        immutable: true
    },

    method: {
        type: String,
        enum: ["cash", "upi", "bank_transfer"],
        required: true,
        immutable: true
    },

    requestId: {
        type: String,
        required: true,
        immutable: true,
        lowercase: true,

        match: /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
    },

    reference: {
        type: String,
        trim: true,
        uppercase: true,
        immutable: true,

        required: function () {
            return this.method !== "cash";
        },

        validate: function (v) {

            return this.method !== "cash" &&
                typeof v === "string" &&
                /^[A-Z0-9][A-Z0-9._/-]{2,79}$/.test(v);

        }
    },

    recordedBy: {
        type: ObjectId,
        ref: "User",
        required: true,
        immutable: true
    },

    recordedAt: {
        type: Date,
        required: true,
        immutable: true
    }

}, {
    versionKey: false
});


// Prevent duplicate payment requests

paymentSchema.index({

    organizationId: 1,

    requestId: 1

}, {
    unique: true
});


// Prevent duplicate external transaction references

paymentSchema.index({

    organizationId: 1,

    reference: 1

}, {

    unique: true,

    partialFilterExpression: {
        reference: {
            $type: "string"
        }
    }

});


// Efficient invoice payment history retrieval

paymentSchema.index({

    organizationId: 1,

    invoiceId: 1,

    recordedAt: -1,

    _id: -1

});


module.exports = mongoose.model(
    "Payment",
    paymentSchema
);
