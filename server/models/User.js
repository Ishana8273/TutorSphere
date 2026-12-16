const mongoose = require("mongoose");
const profileFields = require("../utils/profileFields");

// Private, independent profile sections. No authorization fields.
const roleProfileSchema = new mongoose.Schema(
    Object.fromEntries(
        Object.entries(profileFields).map(([role, fields]) => [
            role,
            new mongoose.Schema(
                Object.fromEntries(
                    Object.entries(fields).map(([field, max]) => [
                        field,
                        { type: String, trim: true, maxlength: max }
                    ])
                ),
                { _id: false, strict: "throw" }
            )
        ])
    ),
    { _id: false, strict: "throw" }
);

const userSchema = new mongoose.Schema(
    {
        firstName: {
            type: String,
            required: [true, "First name is required"],
            trim: true,
            minlength: [2, "First name must contain at least 2 characters"],
            maxlength: [50, "First name cannot exceed 50 characters"],
        },

        lastName: {
            type: String,
            required: [true, "Last name is required"],
            trim: true,
            minlength: [2, "Last name must contain at least 2 characters"],
            maxlength: [50, "Last name cannot exceed 50 characters"],
        },

        email: {
            type: String,
            required: [true, "Email address is required"],
            unique: true,
            lowercase: true,
            trim: true,
            maxlength: 254,
            match: [
                /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
                "Please provide a valid email address",
            ],
        },

        phoneNumber: {
            type: String,
            trim: true,
            default: null,
        },

        passwordHash: {
            type: String,
            required: [true, "Password is required"],
            select: false,
        },

        roles: {
            type: [
                {
                    type: String,
                    enum: ["student", "parent", "tutor"],
                },
            ],
            required: true,
            validate: {
                validator: function (roles) {
                    return (
                        Array.isArray(roles) &&
                        roles.length > 0 &&
                        new Set(roles).size === roles.length
                    );
                },
                message: "Roles must be a non-empty array of unique values",
            },
        },

        roleProfiles: {
            type: roleProfileSchema,
            select: false,
        },

        avatar: {
            type: String,
            default: null,
        },

        accountStatus: {
            type: String,
            enum: ["pending", "active", "suspended"],
            default: "pending",
        },

        emailVerifiedAt: {
            type: Date,
            default: null,
        },

        verificationCodeHash: {
            type: String,
            select: false,
        },

        verificationExpiresAt: {
            type: Date,
            select: false,
        },

        verificationSentAt: {
            type: Date,
            select: false,
        },

        verificationAttempts: {
            type: Number,
            min: 0,
            max: 5,
            select: false,
        },

        authVersion: {
            type: Number,
            min: 0,
        },

        passwordResetIssueId: {
            type: String,
            select: false,
        },

        passwordResetCodeHash: {
            type: String,
            select: false,
        },

        passwordResetExpiresAt: {
            type: Date,
            select: false,
        },

        passwordResetSentAt: {
            type: Date,
            select: false,
        },

        passwordResetWindowAt: {
            type: Date,
            select: false,
        },

        passwordResetSendCount: {
            type: Number,
            min: 0,
            max: 5,
            select: false,
        },

        passwordResetAttempts: {
            type: Number,
            min: 0,
            max: 5,
            select: false,
        },

        phoneVerifiedAt: {
            type: Date,
            default: null,
        },

        lastLoginAt: {
            type: Date,
            default: null,
        },
    },
    {
        timestamps: true,
        versionKey: false,

        toJSON: {
            transform: function (doc, ret) {
                delete ret.passwordHash;
                delete ret.roleProfiles;
                delete ret.verificationCodeHash;
                delete ret.verificationExpiresAt;
                delete ret.verificationSentAt;
                delete ret.verificationAttempts;
                delete ret.authVersion;
                delete ret.passwordResetIssueId;
                delete ret.passwordResetCodeHash;
                delete ret.passwordResetExpiresAt;
                delete ret.passwordResetSentAt;
                delete ret.passwordResetWindowAt;
                delete ret.passwordResetSendCount;
                delete ret.passwordResetAttempts;
                return ret;
            },
        },

        toObject: {
            transform: function (doc, ret) {
                delete ret.passwordHash;
                delete ret.roleProfiles;
                delete ret.verificationCodeHash;
                delete ret.verificationExpiresAt;
                delete ret.verificationSentAt;
                delete ret.verificationAttempts;
                delete ret.authVersion;
                delete ret.passwordResetIssueId;
                delete ret.passwordResetCodeHash;
                delete ret.passwordResetExpiresAt;
                delete ret.passwordResetSentAt;
                delete ret.passwordResetWindowAt;
                delete ret.passwordResetSendCount;
                delete ret.passwordResetAttempts;
                return ret;
            },
        },
    }
);

// Search users by role and account status
userSchema.index({ roles: 1, accountStatus: 1 });

const User = mongoose.model("User", userSchema);

module.exports = User;
