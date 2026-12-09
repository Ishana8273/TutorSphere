
const mongoose = require("mongoose");

const membershipSchema = new mongoose.Schema(
    {
        organizationId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Organization",
            required: true,
            immutable: true,
        },

        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            immutable: true,
        },

        roles: {
            type: [{
                type: String,
                enum: [
                    "admin",
                    "tutor",
                    "student",
                    "parent",
                ],
            }],
            required: true,

            validate: {
                validator: (roles) =>
                    Array.isArray(roles) &&
                    roles.length > 0 &&
                    new Set(roles).size === roles.length,

                message: "Membership roles must be non-empty and unique.",
            },
        },

        status: {
            type: String,
            enum: ["active", "suspended"],
            default: "active",
            required: true,
        },
    },
    {
        timestamps: true,
        versionKey: false,
    }
);

membershipSchema.index(
    {
        organizationId: 1,
        userId: 1,
    },
    {
        unique: true,
    }
);

membershipSchema.index({
    userId: 1,
    status: 1,
});

module.exports = mongoose.model(
    "Membership",
    membershipSchema
);
