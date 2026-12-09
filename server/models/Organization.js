
const mongoose = require("mongoose");

const organizationSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: true,
            trim: true,
            minlength: 2,
            maxlength: 100,
        },

        type: {
            type: String,
            enum: ["solo", "institute"],
            required: true,
            immutable: true,
        },

        createdBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            immutable: true,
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

organizationSchema.index({
    createdBy: 1,
    status: 1,
});

module.exports = mongoose.model(
    "Organization",
    organizationSchema
);
