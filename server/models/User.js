
const mongoose = require("mongoose");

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
                return ret;
            },
        },

        toObject: {
            transform: function (doc, ret) {
                delete ret.passwordHash;
                return ret;
            },
        },
    }
);

// Search users by role and account status
userSchema.index({ roles: 1, accountStatus: 1 });

const User = mongoose.model("User", userSchema);

module.exports = User;
