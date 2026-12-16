const { z } = require("zod");
const User = require("../models/User");
const fields = require("../utils/profileFields");

const schemas = Object.fromEntries(
    Object.entries(fields).map(([role, definitions]) => [
        role,
        z.object(Object.fromEntries(
            Object.entries(definitions).map(([key, max]) => [
                key,
                z.string().trim().max(max)
            ])
        )).strict()
    ])
);

function fail(res, status, message) {
    return res.status(status).json({ success: false, message });
}

// Match the same active account and authentication version read by middleware.
function accountScope(user) {
    const version = user.authVersion ?? 0;
    const scope = {
        _id: user._id,
        accountStatus: "active"
    };

    if (version === 0) {
        scope.$or = [
            { authVersion: 0 },
            { authVersion: { $exists: false } }
        ];
    } else {
        scope.authVersion = version;
    }

    return scope;
}

// Explicit response allowlist. Never return internal authentication data.
function present(user) {
    const profiles = {};

    for (const role of user.roles) {
        if (!Object.hasOwn(fields, role)) continue;
        const stored = user.roleProfiles?.[role];

        profiles[role] = Object.fromEntries(
            Object.keys(fields[role]).map(key => [
                key,
                stored?.[key] ?? ""
            ])
        );
    }

    return {
        firstName: user.firstName,
        lastName: user.lastName,
        email: user.email,
        profiles
    };
}

function success(res, user) {
    return res.status(200).json({
        success: true,
        data: { profile: present(user) }
    });
}

async function getMyProfile(req, res) {
    res.set("Cache-Control", "no-store");

    try {
        const user = await User.findOne(accountScope(req.user))
            .select("firstName lastName email roles +roleProfiles");

        if (!user) {
            return fail(res, 401, "Session expired. Please sign in again.");
        }

        return success(res, user);
    } catch {
        console.error("Unable to read personal profile.");
        return fail(res, 500, "Unable to load profile.");
    }
}

async function updateMyRoleProfile(req, res) {
    res.set("Cache-Control", "no-store");
    const role = req.params.role;

    if (!Object.hasOwn(schemas, role)) {
        return fail(res, 400, "Unknown personal profile role.");
    }

    if (!req.user.roles.includes(role)) {
        return fail(res, 403, "This profile role is not available to your account.");
    }

    const validation = schemas[role].safeParse(req.body);

    if (!validation.success) {
        return fail(res, 400, "Invalid profile fields. Check the field lengths and values.");
    }

    try {
        const user = await User.findOneAndUpdate(
            { ...accountScope(req.user), roles: role },
            { $set: { [`roleProfiles.${role}`]: validation.data } },
            { returnDocument: "after", runValidators: true }
        ).select("firstName lastName email roles +roleProfiles");

        if (!user) {
            return fail(res, 401, "Account access changed. Please sign in again.");
        }

        return success(res, user);
    } catch {
        console.error("Unable to update personal profile.");
        return fail(res, 500, "Unable to save profile.");
    }
}

module.exports = { getMyProfile, updateMyRoleProfile };
