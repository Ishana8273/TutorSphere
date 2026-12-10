
const mongoose = require("mongoose");
const Organization = require("../models/Organization");
const Membership = require("../models/Membership");

const requireTenant = async (req, res, next) => {
    try {
        res.set("Cache-Control", "no-store");

        const { organizationId } = req.params;

        if (!req.user?._id) {
            return res.status(401).json({
                success: false,
                message: "Authentication required.",
            });
        }

        if (!mongoose.isObjectIdOrHexString(organizationId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid organization ID.",
            });
        }

        const membership = await Membership.findOne({
            organizationId,
            userId: req.user._id,
            status: "active",
        })
            .select("organizationId userId roles status")
            .lean();

        if (!membership) {
            return res.status(404).json({
                success: false,
                message: "Organization not found.",
            });
        }

        const organization = await Organization.findOne({
            _id: organizationId,
            status: "active",
        })
            .select("name type status createdBy")
            .lean();

        if (!organization) {
            return res.status(404).json({
                success: false,
                message: "Organization not found.",
            });
        }

        req.tenant = {
            organizationId: organization._id,
            organization,
            membership,
        };

        next();

    } catch (error) {
        console.error(
            "Tenant authorization error:",
            error.name,
            error.code || ""
        );

        return res.status(500).json({
            success: false,
            message: "Unable to verify organization access.",
        });
    }
};

module.exports = requireTenant;

