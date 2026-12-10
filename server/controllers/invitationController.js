
const mongoose = require("mongoose");
const Organization = require("../models/Organization");

const Invitation = require("../models/Invitation");
const Membership = require("../models/Membership");
const User = require("../models/User");

const {
    createInvitationSchema,
} = require("../validators/invitationValidator");

const createInvitation = async (req, res) => {

    const parsed = createInvitationSchema.safeParse(req.body);

    if (!parsed.success) {
        return res.status(400).json({
            success: false,
            message: "Invalid invitation details.",
        });
    }

    const { email, role } = parsed.data;
    const { organizationId, organization } = req.tenant;

    if (organization.type !== "institute") {
        return res.status(403).json({
            success: false,
            message: "Invitations are currently available for institutes only.",
        });
    }

    try {

        const user = await User.findOne({
            email,
            accountStatus: "active",
            roles: role,
        }).select("_id").lean();

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "Eligible active account not found.",
            });
        }

        const scope = {
            organizationId,
            invitedUserId: user._id,
        };

        if (await Membership.exists({
            organizationId,
            userId: user._id,
        })) {
            return res.status(409).json({
                success: false,
                message: "User already has a membership.",
            });
        }

        const now = new Date();

        await Invitation.updateMany({
            ...scope,
            status: "pending",
            expiresAt: { $lte: now },
        }, {
            $set: { status: "expired" },
        });

        const invitation = await Invitation.create({
            ...scope,
            invitedBy: req.user._id,
            role,
            expiresAt: new Date(
                now.getTime() + 7 * 24 * 60 * 60 * 1000
            ),
        });

        return res.status(201).json({
            success: true,
            message: "Invitation created successfully.",
            data: { invitation },
        });

    } catch (error) {

        if (error.code === 11000) {
            return res.status(409).json({
                success: false,
                message: "A pending invitation already exists.",
            });
        }

        console.error(
            "Invitation creation error:",
            error.name,
            error.code || ""
        );

        return res.status(500).json({
            success: false,
            message: "Unable to create invitation.",
        });
    }
};


const getMyInvitations = async (req, res) => {

    try {

        res.set("Cache-Control", "no-store");

        const invitations = await Invitation.find({
            invitedUserId: req.user._id,
            status: "pending",
            expiresAt: { $gt: new Date() },
        })
            .select("organizationId role status expiresAt")
            .populate({
                path: "organizationId",
                match: { status: "active" },
                select: "name type status",
            })
            .sort({ createdAt: -1, _id: -1 })
            .lean();

        return res.status(200).json({
            success: true,
            message: "Invitations retrieved successfully.",
            data: {
                invitations: invitations.filter(
                    invite => !!invite.organizationId
                ),
            },
        });

    } catch (error) {

        console.error(
            "Invitation listing error:",
            error.name,
            error.code || ""
        );

        return res.status(500).json({
            success: false,
            message: "Unable to retrieve invitations.",
        });
    }
};


const acceptInvitation = async (req, res) => {
    const { invitationId } = req.params;
    const userId = req.user._id;

    if (!mongoose.isObjectIdOrHexString(invitationId)) {
        return res.status(400).json({
            success: false,
            message: "Invalid invitation ID.",
        });
    }

    let mongoSession;

    try {
        mongoSession = await mongoose.startSession();

        const result = await mongoSession.withTransaction(async () => {

            const now = new Date();

            // 1. Find the recipient's pending invitation
            const filter = {
                _id: invitationId,
                invitedUserId: userId,
                status: "pending",
                expiresAt: { $gt: now },
            };

            const invitation = await Invitation.findOne(filter)
                .session(mongoSession);

            if (!invitation) return { status: 404 };

            // 2. Verify the organization
            const organization = await Organization.findOne({
                _id: invitation.organizationId,
                type: "institute",
                status: "active",
            }).session(mongoSession);

            if (!organization) return { status: 404 };

            // 3. Verify account eligibility
            const eligible = await User.exists({
                _id: userId,
                accountStatus: "active",
                roles: invitation.role,
            }).session(mongoSession);

            if (!eligible) return { status: 403 };

            // 4. Prevent duplicate memberships
            const existing = await Membership.exists({
                organizationId: invitation.organizationId,
                userId,
            }).session(mongoSession);

            if (existing) return { status: 409 };

            // 5. Mark invitation accepted
            const accepted = await Invitation.findOneAndUpdate(
                {
                    ...filter,
                    expiresAt: { $gt: new Date() },
                },
                {
                    $set: { status: "accepted" },
                },
                {
                    new: true,
                    session: mongoSession,
                    runValidators: true,
                }
            );

            if (!accepted) return { status: 404 };

            // 6. Create organization membership
            const membership = new Membership({
                organizationId: invitation.organizationId,
                userId,
                roles: [invitation.role],
                status: "active",
            });

            await membership.save({
                session: mongoSession,
            });

            return {
                status: 200,
                membership,
                invitation: accepted,
            };
        });

        const messages = {
            200: "Invitation accepted successfully.",
            403: "Account is not eligible for this invitation.",
            404: "Invitation not found or unavailable.",
            409: "User already has a membership.",
        };

        if (result.status !== 200) {
            return res.status(result.status).json({
                success: false,
                message: messages[result.status],
            });
        }

        return res.status(200).json({
            success: true,
            message: messages[200],
            data: {
                invitation: result.invitation,
                membership: result.membership,
            },
        });

    } catch (error) {

        if (error.code === 11000) {
            return res.status(409).json({
                success: false,
                message: "User already has a membership.",
            });
        }

        console.error(
            "Invitation acceptance error:",
            error.name,
            error.code || ""
        );

        return res.status(500).json({
            success: false,
            message: "Unable to accept invitation.",
        });

    } finally {

        if (mongoSession) {
            await mongoSession.endSession().catch(() => {
                console.error("Unable to close MongoDB session.");
            });
        }
    }
};


const getOrganizationInvitations = async (req, res) => {
    try {
        const invitations = await Invitation.find({
            organizationId: req.tenant.organizationId,
            status: "pending",
            expiresAt: { $gt: new Date() },
        })
            .select("invitedUserId role status expiresAt createdAt")
            .sort({ createdAt: -1, _id: -1 })
            .lean();

        return res.status(200).json({
            success: true,
            message: "Organization invitations retrieved successfully.",
            data: { invitations },
        });

    } catch (error) {
        console.error(
            "Organization invitation listing error:",
            error.name,
            error.code || ""
        );

        return res.status(500).json({
            success: false,
            message: "Unable to retrieve invitations.",
        });
    }
};

const cancelInvitation = async (req, res) => {
    const { invitationId } = req.params;

    if (!mongoose.isObjectIdOrHexString(invitationId)) {
        return res.status(400).json({
            success: false,
            message: "Invalid invitation ID.",
        });
    }

    try {
        const invitation = await Invitation.findOneAndUpdate(
            {
                _id: invitationId,
                organizationId: req.tenant.organizationId,
                status: "pending",
                expiresAt: { $gt: new Date() },
            },
            {
                $set: { status: "cancelled" },
            },
            {
                new: true,
                runValidators: true,
            }
        );

        if (!invitation) {
            return res.status(404).json({
                success: false,
                message: "Invitation not found or unavailable.",
            });
        }

        return res.status(200).json({
            success: true,
            message: "Invitation cancelled successfully.",
            data: { invitation },
        });

    } catch (error) {
        console.error(
            "Invitation cancellation error:",
            error.name,
            error.code || ""
        );

        return res.status(500).json({
            success: false,
            message: "Unable to cancel invitation.",
        });
    }
};



module.exports = {
    createInvitation,
    getMyInvitations,
    acceptInvitation,
    getOrganizationInvitations,
    cancelInvitation,
};