const crypto = require("node:crypto");
const mongoose = require("mongoose");
const nodemailer = require("nodemailer");
const { z } = require("zod");
const { rateLimit } = require("express-rate-limit");
const User = require("../models/User");
const Session = require("../models/Session");
const { hashPassword } = require("../utils/password");

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const MAX_SENDS = 5;
const MAX_ATTEMPTS = 5;

const emailSchema = z.object({
    email: z.string().trim().email().max(254).toLowerCase()
}).strict();

const resetSchema = emailSchema.extend({
    code: z.string().trim().regex(/^[0-9]{6}$/),
    password: z.string().min(8).refine(
        value => Buffer.byteLength(value, "utf8") <= 72
    )
}).strict();

function limit(max) {
    return rateLimit({
        windowMs: 15 * MINUTE,
        limit: max,
        standardHeaders: "draft-8",
        legacyHeaders: false,
        handler: (req, res) => {
            res.set("Cache-Control", "no-store");
            return fail(res, 429, "Too many attempts. Try again later.");
        }
    });
}

const requestResetLimit = limit(5);
const resetPasswordLimit = limit(10);

function fail(res, status, message) {
    return res.status(status).json({ success: false, message });
}

function invalid(res) {
    return fail(res, 400, "Invalid, expired or exhausted reset code.");
}

function hashCode(code, userId, issueId) {
    const secret = process.env.EMAIL_OTP_SECRET;
    if (!secret || !/^[a-fA-F0-9]{64}$/.test(secret)) {
        throw new Error("Missing OTP secret.");
    }
    return crypto.createHmac("sha256", Buffer.from(secret, "hex"))
        .update(`password-reset:${userId}:${issueId}:${code}`)
        .digest("hex");
}

function mailer() {
    const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM } = process.env;
    const port = Number(SMTP_PORT || 587);
    if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS || !SMTP_FROM ||
        ![465, 587].includes(port)) {
        throw new Error("SMTP is not configured.");
    }
    return nodemailer.createTransport({
        host: SMTP_HOST,
        port,
        secure: port === 465,
        requireTLS: port === 587,
        auth: { user: SMTP_USER, pass: SMTP_PASS },
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000
    });
}

// Recovery does not activate pending or suspended accounts.
const eligible = {
    accountStatus: "active",
    emailVerifiedAt: { $type: "date" }
};

async function sendResetCode(email) {
    const user = await User.findOne({ email, ...eligible }).select(
        "+passwordHash +passwordResetSentAt +passwordResetWindowAt +passwordResetSendCount"
    );
    if (!user) return;

    const now = new Date();
    const windowAt = user.passwordResetWindowAt;
    const fresh = !windowAt || now.getTime() - windowAt.getTime() >= HOUR;
    const sent = fresh ? 0 : user.passwordResetSendCount;
    if (!Number.isSafeInteger(sent) || sent < 0 || sent >= MAX_SENDS) return;
    if (user.passwordResetSentAt && now - user.passwordResetSentAt < MINUTE) return;

    const transport = mailer();
    const code = crypto.randomInt(0, 1000000).toString().padStart(6, "0");
    const issueId = crypto.randomUUID();

    // Compare-and-set prevents two parallel sends from reserving the same slot.
    const reserved = await User.updateOne({
        _id: user._id,
        email,
        ...eligible,
        passwordHash: user.passwordHash,
        passwordResetWindowAt: windowAt ?? null,
        passwordResetSendCount: user.passwordResetSendCount ?? null,
        passwordResetSentAt: user.passwordResetSentAt ?? null
    }, {
        $set: {
            passwordResetIssueId: issueId,
            passwordResetCodeHash: hashCode(code, user._id, issueId),
            passwordResetExpiresAt: new Date(now.getTime() + 10 * MINUTE),
            passwordResetAttempts: 0,
            passwordResetSentAt: now,
            passwordResetWindowAt: fresh ? now : windowAt,
            passwordResetSendCount: sent + 1
        }
    });
    if (reserved.matchedCount !== 1) return;

    await transport.sendMail({
        from: process.env.SMTP_FROM,
        to: email,
        subject: "Reset your TutorSphere password",
        text: [
            "Your TutorSphere password reset code is:",
            "",
            code,
            "",
            "Enter this code in TutorSphere within 10 minutes.",
            "If you did not request a password reset, ignore this email.",
            "Never share this code with anyone."
        ].join("\n")
    });
}

async function requestPasswordReset(req, res) {
    res.set("Cache-Control", "no-store");
    const parsed = emailSchema.safeParse(req.body);
    if (!parsed.success) return fail(res, 400, "Invalid email address.");

    try {
        await sendResetCode(parsed.data.email);
    } catch {
        // Never log the address, OTP, password or SMTP credentials.
        console.error("Password reset delivery could not be completed.");
    }

    // Identical response for unknown, ineligible and eligible accounts.
    return res.status(200).json({
        success: true,
        message: "If eligible, a reset code has been requested.",
        data: { requested: true }
    });
}

async function resetPassword(req, res) {
    res.set("Cache-Control", "no-store");
    const parsed = resetSchema.safeParse(req.body);
    if (!parsed.success) return fail(res, 400, "Invalid reset details.");

    try {
        const { email, code, password } = parsed.data;
        const user = await User.findOne({
            email,
            ...eligible,
            passwordResetExpiresAt: { $gt: new Date() },
            passwordResetAttempts: { $lt: MAX_ATTEMPTS }
        }).select("+passwordHash +passwordResetIssueId +passwordResetCodeHash");
        if (!user || !user.passwordResetIssueId || !user.passwordResetCodeHash) {
            return invalid(res);
        }

        const scope = {
            _id: user._id,
            email,
            ...eligible,
            passwordHash: user.passwordHash,
            passwordResetIssueId: user.passwordResetIssueId,
            passwordResetCodeHash: user.passwordResetCodeHash
        };
        const actual = hashCode(code, user._id, user.passwordResetIssueId);
        const attempt = await User.updateOne({
            ...scope,
            passwordResetExpiresAt: { $gt: new Date() },
            passwordResetAttempts: { $lt: MAX_ATTEMPTS }
        }, { $inc: { passwordResetAttempts: 1 } });
        if (attempt.matchedCount !== 1) return invalid(res);

        const a = Buffer.from(actual, "hex");
        const b = Buffer.from(user.passwordResetCodeHash, "hex");
        if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
            return invalid(res);
        }
        const passwordHash = await hashPassword(password);

        // Password change, code consumption and session revocation commit together.
        const changed = await mongoose.connection.transaction(async session => {
            const updated = await User.updateOne({
                ...scope,
                passwordResetExpiresAt: { $gt: new Date() }
            }, {
                $set: { passwordHash },
                $inc: { authVersion: 1 },
                $unset: {
                    passwordResetIssueId: "",
                    passwordResetCodeHash: "",
                    passwordResetExpiresAt: "",
                    passwordResetAttempts: ""
                }
            }, { session });
            if (updated.matchedCount !== 1) return false;
            await Session.updateMany({ userId: user._id, revokedAt: null }, {
                $set: { revokedAt: new Date() }
            }, { session });
            return true;
        });
        if (!changed) return invalid(res);

        // Do not clear a potentially unrelated account's browser cookie here.
        return res.status(200).json({
            success: true,
            message: "Password reset successfully. Sign in again.",
            data: { reset: true }
        });
    } catch {
        console.error("Password reset failed.");
        return fail(res, 500, "Unable to reset password. Try again later.");
    }
}

module.exports = {
    requestResetLimit,
    resetPasswordLimit,
    requestPasswordReset,
    resetPassword
};
