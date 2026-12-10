
const mongoose = require("mongoose");
const Organization = require("../models/Organization");
const Membership = require("../models/Membership");

const {
    createOrganizationSchema,
    updateMembershipStatusSchema,
} = require("../validators/organizationValidator");

const createOrganization = async (req, res) => {

    // 1. Verify creator eligibility
    if (!req.user.roles.includes("tutor")) {
        return res.status(403).json({
            success: false,
            message: "Only tutors can create organizations.",
        });
    }

    // 2. Validate request data
    const parsed = createOrganizationSchema.safeParse(req.body);

    if (!parsed.success) {
        return res.status(400).json({
            success: false,
            message: "Invalid organization details.",
            errors: parsed.error.issues.map(issue => ({
                field: issue.path.join("."),
                message: issue.message,
            })),
        });
    }

    const { name, type } = parsed.data;
    const userId = req.user._id;

    let mongoSession;

    try {

        // 3. Start MongoDB session
        mongoSession = await mongoose.startSession();

        // 4. Create organization and membership atomically
        const result = await mongoSession.withTransaction(async () => {

            const organization = new Organization({
                name,
                type,
                createdBy: userId,
            });

            await organization.save({
                session: mongoSession,
            });

            const membership = new Membership({
                organizationId: organization._id,
                userId,
                roles: type === "solo"
                    ? ["admin", "tutor"]
                    : ["admin"],
            });

            await membership.save({
                session: mongoSession,
            });

            return { organization, membership };
        });

        // 5. Send response after successful commit
        return res.status(201).json({
            success: true,
            message: "Organization created successfully.",
            data: result,
        });

    } catch (error) {

        console.error(
            "Organization creation error:",
            error.name,
            error.code || ""
        );

        return res.status(500).json({
            success: false,
            message: "Unable to create organization.",
        });

    } finally {

        // 6. Close MongoDB session
        if (mongoSession) {
            await mongoSession.endSession().catch(() => {
                console.error("Unable to close MongoDB session.");
            });
        }
    }
};


const getMyOrganizations = async (req, res) => {
    try {
        const memberships = await Membership.find({
            userId: req.user._id,
            status: "active",
        })
            .select("organizationId roles status")
            .populate({
                path: "organizationId",
                match: { status: "active" },
                select: "name type status",
            })
            .sort({ createdAt: -1, _id: -1 })
            .lean();

        const organizations = memberships
            .filter(member => member.organizationId !== null)
            .map(member => ({
                organization: member.organizationId,
                membership: {
                    _id: member._id,
                    roles: member.roles,
                    status: member.status,
                },
            }));

        return res.status(200).json({
            success: true,
            message: "Organizations retrieved successfully.",
            data: { organizations },
        });

    } catch (error) {
        console.error(
            "Organization listing error:",
            error.name,
            error.code || ""
        );

        return res.status(500).json({
            success: false,
            message: "Unable to retrieve organizations.",
        });
    }
};


const getOrganizationDetails = (req, res) => {
    const { organization, membership } = req.tenant;

    return res.status(200).json({
        success: true,
        message: "Organization retrieved successfully.",
        data: {
            organization: {
                _id: organization._id,
                name: organization.name,
                type: organization.type,
                status: organization.status,
            },
            membership: {
                _id: membership._id,
                roles: membership.roles,
                status: membership.status,
            },
        },
    });
};


const getOrganizationMembers = async (req, res) => {
    try {
        const members = await Membership.find({
            organizationId: req.tenant.organizationId,
        })
            .select("userId roles status createdAt")
            .sort({ createdAt: 1, _id: 1 })
            .lean();

        return res.status(200).json({
            success: true,
            message: "Organization members retrieved successfully.",
            data: { members },
        });

    } catch (error) {
        console.error(
            "Organization member listing error:",
            error.name,
            error.code || ""
        );

        return res.status(500).json({
            success: false,
            message: "Unable to retrieve organization members.",
        });
    }
};


const updateMembershipStatus = async (req, res) => {
    const { membershipId } = req.params;
    const organizationId = req.tenant.organizationId;

    if (!mongoose.isObjectIdOrHexString(membershipId)) {
        return res.status(400).json({
            success: false,
            message: "Invalid membership ID.",
        });
    }

    const parsed = updateMembershipStatusSchema.safeParse(req.body);

    if (!parsed.success) {
        return res.status(400).json({
            success: false,
            message: "Invalid membership status.",
        });
    }

    try {
        const scope = {
            _id: membershipId,
            organizationId,
        };

        const membership = await Membership.findOneAndUpdate(
            {
                ...scope,
                roles: { $ne: "admin" },
            },
            {
                $set: {
                    status: parsed.data.status,
                },
            },
            {
                new: true,
                runValidators: true,
            }
        ).select("organizationId userId roles status");

        if (!membership) {
            const protectedAdmin = await Membership.exists({
                ...scope,
                roles: "admin",
            });

            if (protectedAdmin) {
                return res.status(403).json({
                    success: false,
                    message: "Administrator memberships are protected.",
                });
            }

            return res.status(404).json({
                success: false,
                message: "Membership not found.",
            });
        }

        return res.status(200).json({
            success: true,
            message: "Membership status updated successfully.",
            data: { membership },
        });

    } catch (error) {
        console.error(
            "Membership update error:",
            error.name,
            error.code || ""
        );

        return res.status(500).json({
            success: false,
            message: "Unable to update membership status.",
        });
    }
};



module.exports = {
    createOrganization,
    getMyOrganizations,
    getOrganizationDetails,
    getOrganizationMembers,
    updateMembershipStatus,
};