
const mongoose = require("mongoose");
const Organization = require("../models/Organization");
const Membership = require("../models/Membership");

const {
    createOrganizationSchema,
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


module.exports = {
    createOrganization,
    getMyOrganizations,
};