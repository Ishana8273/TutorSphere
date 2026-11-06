
const mongoose = require("mongoose");

const sessionSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            index: true,
        },

        refreshTokenHash: {
            type: String,
            required: true,
            unique: true,
            select: false,
        },

        tokenFamily: {
            type: String,
            required: true,
            index: true,
        },

        expiresAt: {
            type: Date,
            required: true,
        },

        revokedAt: {
            type: Date,
            default: null,
        },

        replacedBySessionId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Session",
            default: null,
        },

        userAgent: {
            type: String,
            default: null,
        },

        ipAddress: {
            type: String,
            default: null,
        },

        lastUsedAt: {
            type: Date,
            default: Date.now,
        },
    },
    {
        timestamps: true,
        versionKey: false,
    }
);

// Automatically delete expired sessions.
sessionSchema.index(
    { expiresAt: 1 },
    { expireAfterSeconds: 0 }
);

// Useful for retrieving a user's active sessions.
sessionSchema.index({
    userId: 1,
    revokedAt: 1,
});

const Session = mongoose.model("Session", sessionSchema);

module.exports = Session;



// Field	          Purpose
// userId	          Identifies the account
// refreshTokenHash	  Stores the hashed refresh token
// tokenFamily	      Groups tokens belonging to one login session
// expiresAt	      Defines session expiration
// revokedAt	      Records when a session was revoked
// replacedBySessionId	Tracks token rotation
// userAgent	        Identifies browser/device information
// ipAddress	        Records the login IP
// lastUsedAt	        Tracks the last session activity
