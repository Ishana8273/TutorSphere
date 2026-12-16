const mongoose = require("mongoose");
const Organization = require("../models/Organization");
const Membership = require("../models/Membership");
const User = require("../models/User");
const fields = require("../utils/instituteProfileFields");

const { instituteProfileSchema } = require("../validators/profileInputValidator");

function failure(status, message) {
    return { status, body: { success: false, message } };
}

function present(organization) {
    return {
        organizationId: String(organization._id),
        name: organization.name,
        type: organization.type,
        fields: Object.fromEntries(
            Object.keys(fields).map(key => [
                key,
                organization.instituteProfile?.[key] ?? ""
            ])
        )
    };
}

async function handle(req, res, write, type) {
    const label = type === "solo" ? "teaching" : "institute";
    res.set("Cache-Control", "no-store");
    if (Object.keys(req.query).length) {
        return res.status(400).json(failure(400, "Unexpected query parameters.").body);
    }

    const validation = write ? instituteProfileSchema.safeParse(req.body) : null;
    if (write && !validation.success) {
        return res.status(400).json(failure(400, `Invalid ${label} profile fields.`).body);
    }

    try {
        const result = await mongoose.connection.transaction(async session => {
            const organizationId = req.tenant.organizationId;
            const member = await Membership.exists({
                _id: req.tenant.membership._id,
                organizationId,
                userId: req.user._id,
                status: "active",
                roles: "admin"
            }).session(session);

            if (!member) return failure(403, "Administrator access required.");

            const version = req.user.authVersion ?? 0;
            const account = { _id: req.user._id, accountStatus: "active" };
            if (version === 0) {
                account.$or = [
                    { authVersion: 0 },
                    { authVersion: { $exists: false } }
                ];
            } else {
                account.authVersion = version;
            }

            if (!await User.exists(account).session(session)) {
                return failure(401, "Session expired. Please sign in again.");
            }

            const scope = {
                _id: organizationId,
                status: "active",
                type,
                ...(type === "solo" ? { createdBy: req.user._id } : {})
            };

            const query = write
                ? Organization.findOneAndUpdate(
                    scope,
                    { $set: { instituteProfile: validation.data } },
                    { returnDocument: "after", runValidators: true }
                )
                : Organization.findOne(scope);

            const organization = await query
                .select("name type +instituteProfile")
                .session(session)
                .lean();

            if (!organization) {
                return failure(404, `Active ${label} workspace not found.`);
            }

            return {
                status: 200,
                body: {
                    success: true,
                    data: { profile: present(organization) }
                }
            };
        }, { readConcern: { level: "snapshot" } });

        return res.status(result.status).json(result.body);
    } catch (error) {
        console.error("Workspace profile error:", error.name, error.code || "");
        return res.status(500).json(failure(500, `Unable to process ${label} profile.`).body);
    }
}

exports.getInstituteProfile = (req, res) => handle(req, res, false, "institute");
exports.updateInstituteProfile = (req, res) => handle(req, res, true, "institute");

exports.getTeachingProfile = (req, res) => handle(req, res, false, "solo");
exports.updateTeachingProfile = (req, res) => handle(req, res, true, "solo");
