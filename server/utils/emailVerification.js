const crypto = require("node:crypto");
const nodemailer = require("nodemailer");
const User = require("../models/User");

const CODE_LIFETIME = 10 * 60 * 1000;
const RESEND_INTERVAL = 60 * 1000;

function hashCode(code, userId) {
    const secret = process.env.EMAIL_OTP_SECRET;

    if (!secret || !/^[a-fA-F0-9]{64}$/.test(secret)) {
        throw new Error("EMAIL_OTP_SECRET is not configured.");
    }

    return crypto
        .createHmac("sha256", Buffer.from(secret, "hex"))
        .update(`email-verification:${userId}:${code}`)
        .digest("hex");
}

function createMailer() {
    const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM } = process.env;
    const port = Number(SMTP_PORT || 587);

    if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS || !SMTP_FROM || ![465, 587].includes(port)) {
        throw new Error("SMTP is not configured.");
    }

    return nodemailer.createTransport({
        host: SMTP_HOST,
        port,
        secure: port === 465,
        requireTLS: port === 587,
        auth: {
            user: SMTP_USER,
            pass: SMTP_PASS
        },
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000
    });
}

async function sendVerificationEmail(user) {
    try {
        const mailer = createMailer();
        const now = new Date();
        const code = crypto.randomInt(0, 1000000).toString().padStart(6, "0");
        const reserved = await User.findOneAndUpdate(
            {
                _id: user._id,
                email: user.email,
                accountStatus: "pending",
                emailVerifiedAt: null,
                $or: [
                    { verificationSentAt: null },
                    { verificationSentAt: { $lte: new Date(now.getTime() - RESEND_INTERVAL) } }
                ]
            },
            {
                $set: {
                    verificationCodeHash: hashCode(code, user._id),
                    verificationAttempts: 0,
                    verificationExpiresAt: new Date(now.getTime() + CODE_LIFETIME),
                    verificationSentAt: now
                }
            },
            { returnDocument: "after" }
        );

        if (!reserved) return false;

        const delivery = await mailer.sendMail({
            from: process.env.SMTP_FROM,
            to: user.email,
            subject: "Verify your TutorSphere account",
            text: [
                "Welcome to TutorSphere.",
                "",
                "Your six-digit verification OTP is:",
                code,
                "",
                "Open TutorSphere, select Verify email, and enter this code",
                "with the password you chose during registration.",
                "The code expires in 10 minutes and can only be used once.",
                "If you did not create this account, ignore this email.",
                "Never share your verification code or password."
            ].join("\n")
        });

        return Array.isArray(delivery.accepted) && delivery.accepted.length > 0;
    } catch {
        // Do not log SMTP credentials, recipient addresses or verification codes.
        console.error("TutorSphere verification email delivery failed.");
        return false;
    }
}

module.exports = { hashCode, sendVerificationEmail };
