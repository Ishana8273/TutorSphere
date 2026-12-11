
const mongoose = require("mongoose");

const invitationSchema = new mongoose.Schema({
    organizationId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Organization",
        required: true,
        immutable: true,
    },

    invitedUserId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
        immutable: true,
    },

    invitedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
        immutable: true,
    },

    role: {
        type: String,
        enum: ["tutor", "student", "parent"],
        required: true,
        immutable: true,
    },

    status: {
        type: String,
        enum: ["pending", "accepted", "expired", "cancelled"],
        default: "pending",
        required: true,
    },

    expiresAt: {
        type: Date,
        required: true,
    },

}, {
    timestamps: true,
    versionKey: false,
});

invitationSchema.index(
    { organizationId: 1, invitedUserId: 1 },
    {
        unique: true,
        partialFilterExpression: {
            status: "pending",
        },
    }
);

invitationSchema.index({
    invitedUserId: 1,
    status: 1,
    expiresAt: 1,
});

module.exports = mongoose.model(
    "Invitation",
    invitationSchema
);

