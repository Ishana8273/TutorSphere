const mongoose = require("mongoose");
const fields = require("../utils/instituteProfileFields");

const instituteProfileSchema = new mongoose.Schema(
    Object.fromEntries(
        Object.entries(fields).map(([key, max]) => [
            key,
            { type: String, trim: true, maxlength: max, default: "" }
        ])
    ),
    { _id: false }
);

const organizationSchema = new mongoose.Schema({
    name: {
        type: String,
        required: true,
        trim: true,
        minlength: 2,
        maxlength: 100
    },
    type: {
        type: String,
        enum: ["solo", "institute"],
        required: true,
        immutable: true
    },
    createdBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
        immutable: true
    },
    status: {
        type: String,
        enum: ["active", "suspended"],
        default: "active",
        required: true
    },
    instituteProfile: {
        type: instituteProfileSchema,
        select: false,
        default: undefined
    }
}, { timestamps: true, versionKey: false });

organizationSchema.index({ createdBy: 1, status: 1 });

// Protect private organization profile data on existing serialization paths.
for (const option of ["toJSON", "toObject"]) {
    organizationSchema.set(option, {
        transform(_doc, ret) {
            delete ret.instituteProfile;
            return ret;
        }
    });
}

module.exports = mongoose.model("Organization", organizationSchema);
