const { z } = require("zod");
const { rateLimit } = require("express-rate-limit");
const User = require("../models/User");
const { comparePassword } = require("../utils/password");

const inputSchema = z.object({
    role: z.enum(["student", "tutor", "parent"]),
    password: z.string().min(1).refine(
        value => Buffer.byteLength(value, "utf8") <= 72
    ),
    adultConfirmed: z.literal(true)
}).strict();

const addAccountRoleLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: (_req, res) => {
        res.set("Cache-Control", "no-store");
        return res.status(429).json({
            success: false,
            message: "Too many attempts. Try again later."
        });
    }
});

function accountScope(user) {
    const version = user.authVersion ?? 0;
    return {
        _id: user._id,
        accountStatus: "active",
        ...(version === 0
            ? { $or: [
                { authVersion: 0 },
                { authVersion: { $exists: false } }
            ] }
            : { authVersion: version })
    };
}

function fail(res, status, message) {
    return res.status(status).json({ success: false, message });
}

async function addAccountRole(req, res) {
    res.set("Cache-Control", "no-store");
    const parsed = inputSchema.safeParse(req.body);
    if (!parsed.success) {
        return fail(res, 400, "Invalid role or confirmation details.");
    }

    try {
        const { role, password } = parsed.data;
        const scope = accountScope(req.user);
        const user = await User.findOne(scope).select("+passwordHash");
        if (!user) {
            return fail(res, 401, "Session expired. Sign in again.");
        }
        if (!(await comparePassword(password, user.passwordHash))) {
            return fail(res, 403, "Password confirmation failed.");
        }
        if (!(user.emailVerifiedAt instanceof Date)) {
            return fail(res, 403, "Verify your email before adding account roles.");
        }

        // A global role is a declared account purpose, not a tenant permission.
        // The password/version guard also rejects a concurrent password reset.
        const updated = await User.findOneAndUpdate(
            {
                ...scope,
                passwordHash: user.passwordHash,
                emailVerifiedAt: user.emailVerifiedAt
            },
            { $addToSet: { roles: role } },
            { returnDocument: "after", runValidators: true }
        ).select("roles");

        if (!updated) {
            return fail(res, 401, "Account access changed. Sign in again.");
        }
        return res.status(200).json({
            success: true,
            message: "Account role saved. Workspace permissions are unchanged.",
            data: { roles: updated.roles }
        });
    } catch {
        console.error("Account role update failed.");
        return fail(res, 500, "Unable to update account roles.");
    }
}

module.exports = { accountScope, addAccountRoleLimit, addAccountRole };
