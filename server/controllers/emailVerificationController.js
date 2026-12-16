const crypto = require("node:crypto");
const { z } = require("zod");
const { rateLimit } = require("express-rate-limit");
const User = require("../models/User");
const { comparePassword } = require("../utils/password");
const { hashCode, sendVerificationEmail } = require("../utils/emailVerification");

const credentials = z.object({
    email: z.string().trim().email().max(254).transform(value => value.toLowerCase()),
    password: z.string().min(1).refine(value => Buffer.byteLength(value, "utf8") <= 72)
}).strict();

const verificationSchema = credentials.extend({
    code: z.string().trim().regex(/^\d{6}$/)
}).strict();

function limiter(windowMs, limit) {
    return rateLimit({
        windowMs,
        limit,
        standardHeaders: "draft-8",
        legacyHeaders: false,
        handler: (req, res) => {
            res.set("Cache-Control", "no-store");
            return res.status(429).json({
                success: false,
                message: "Too many attempts. Please try again later."
            });
        }
    });
}

const registrationLimit = limiter(60 * 60 * 1000, 10);
const verificationLimit = limiter(15 * 60 * 1000, 10);
const resendLimit = limiter(15 * 60 * 1000, 5);

function fail(res, status, message) {
    return res.status(status).json({ success: false, message });
}

async function verifyEmail(req, res) {
    res.set("Cache-Control", "no-store");
    const validation = verificationSchema.safeParse(req.body);

    if (!validation.success) {
        return fail(res, 400, "Invalid verification details.");
    }

    try {
        const { email, password, code } = validation.data;
        const scope = {
            email,
            accountStatus: "pending",
            emailVerifiedAt: null,
            verificationExpiresAt: { $gt: new Date() },
            verificationAttempts: { $lt: 5 }
        };

        const user = await User.findOne(scope).select(
            "+passwordHash +verificationCodeHash +verificationSentAt"
        );

        if (!user || !await comparePassword(password, user.passwordHash)) {
            return fail(res, 400, "Invalid, expired or exhausted OTP. Request a new code if needed.");
        }

        // Bind the attempt to the exact issued OTP and unchanged account.
        const issued = {
            _id: user._id,
            email,
            accountStatus: "pending",
            emailVerifiedAt: null,
            passwordHash: user.passwordHash,
            verificationCodeHash: user.verificationCodeHash,
            verificationSentAt: user.verificationSentAt
        };

        const codeHash = hashCode(code, user._id);

        // Reserve one attempt atomically before comparing the OTP.
        const attempt = await User.updateOne(
            {
                ...issued,
                verificationExpiresAt: { $gt: new Date() },
                verificationAttempts: { $lt: 5 }
            },
            { $inc: { verificationAttempts: 1 } }
        );

        if (attempt.matchedCount !== 1) {
            return fail(res, 400, "Invalid, expired or exhausted OTP. Request a new code if needed.");
        }

        const expected = Buffer.from(user.verificationCodeHash, "hex");
        const actual = Buffer.from(codeHash, "hex");

        if (
            expected.length !== actual.length ||
            !crypto.timingSafeEqual(expected, actual)
        ) {
            return fail(res, 400, "Invalid, expired or exhausted OTP. Request a new code if needed.");
        }

        // The fifth reserved attempt can succeed, but no sixth is admitted.
        // A resend or status change invalidates this activation condition.
        const activated = await User.findOneAndUpdate(
            {
                ...issued,
                verificationExpiresAt: { $gt: new Date() }
            },
            {
                $set: {
                    accountStatus: "active",
                    emailVerifiedAt: new Date()
                },
                $unset: {
                    verificationCodeHash: "",
                    verificationExpiresAt: "",
                    verificationSentAt: "",
                    verificationAttempts: ""
                }
            },
            { returnDocument: "after" }
        );

        if (!activated) {
            return fail(res, 400, "Invalid or expired verification details.");
        }

        return res.status(200).json({
            success: true,
            message: "Email verified. You can now sign in.",
            data: { activated: true }
        });
    } catch {
        console.error("Email verification failed.");
        return fail(res, 500, "Unable to verify email. Please try again later.");
    }
}

async function resendVerification(req, res) {
    res.set("Cache-Control", "no-store");
    const validation = credentials.safeParse(req.body);

    if (!validation.success) {
        return fail(res, 400, "Invalid verification details.");
    }

    try {
        const { email, password } = validation.data;
        const user = await User.findOne({
            email,
            accountStatus: "pending",
            emailVerifiedAt: null
        }).select("+passwordHash");

        if (user && await comparePassword(password, user.passwordHash)) {
            await sendVerificationEmail(user);
        }

        // Do not confirm whether an account exists or whether it received mail.
        return res.status(200).json({
            success: true,
            message: "If eligible, a verification email has been requested.",
            data: { requested: true }
        });
    } catch {
        console.error("Verification resend failed.");
        return fail(res, 500, "Unable to process verification. Please try again later.");
    }
}

module.exports = {
    registrationLimit,
    verificationLimit,
    resendLimit,
    verifyEmail,
    resendVerification
};
