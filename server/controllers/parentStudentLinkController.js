
const mongoose = require("mongoose");

const ParentStudentLink = require("../models/ParentStudentLink");
const Membership = require("../models/Membership");
const User = require("../models/User");

const {
    createParentStudentLinkSchema,
    updateParentStudentLinkStatusSchema,
} = require("../validators/parentStudentLinkValidator");

// ==========================================
// Common helper functions
// ==========================================

const fail = (res, status, message) =>
    res.status(status).json({
        success: false,
        message,
    });

const handleError = (res, error) => {

    if (error.code === 11000) {
        return fail(
            res,
            409,
            "Relationship already exists. Restore it if revoked."
        );
    }

    console.error(
        "Parent-student link error:",
        error.name,
        error.code || ""
    );

    return fail(
        res,
        500,
        "Unable to process relationship request."
    );
};

// ==========================================
// Verify member eligibility
// ==========================================

const eligibleMember = async (
    organizationId,
    membershipId,
    role
) => {

    const member = await Membership.findOne({
        _id: membershipId,
        organizationId,
        status: "active",
        roles: role,
    })
        .select("userId")
        .lean();

    return member && await User.exists({
        _id: member.userId,
        accountStatus: "active",
        roles: role,
    });
};

const eligiblePair = async (organizationId, pair) => {

    if (
        String(pair.parentMembershipId).toLowerCase() ===
        String(pair.studentMembershipId).toLowerCase()
    ) {
        return false;
    }

    return await eligibleMember(
        organizationId,
        pair.parentMembershipId,
        "parent"
    ) && await eligibleMember(
        organizationId,
        pair.studentMembershipId,
        "student"
    );
};

// ==========================================
// 1. Create parent-student relationship
// ==========================================

const createParentStudentLink = async (req, res) => {

    const parsed = createParentStudentLinkSchema.safeParse(
        req.body
    );

    if (!parsed.success) {
        return fail(
            res,
            400,
            "Invalid relationship details."
        );
    }

    const organizationId = req.tenant.organizationId;

    try {

        if (!await eligiblePair(
            organizationId,
            parsed.data
        )) {
            return fail(
                res,
                404,
                "Eligible parent or student not found."
            );
        }

        const link = await ParentStudentLink.create({
            ...parsed.data,
            organizationId,
            createdBy: req.user._id,
        });

        return res.status(201).json({
            success: true,
            data: { link },
        });

    } catch (error) {
        return handleError(res, error);
    }
};

// ==========================================
// 2. Retrieve organization relationships
// ==========================================

const getParentStudentLinks = async (req, res) => {

    const status = req.query.status ?? "active";

    if (!["active", "revoked"].includes(status)) {
        return fail(
            res,
            400,
            "Invalid relationship status filter."
        );
    }

    try {

        const links = await ParentStudentLink.find({
            organizationId: req.tenant.organizationId,
            status,
        })
            .sort({ createdAt: -1, _id: -1 })
            .lean();

        return res.status(200).json({
            success: true,
            data: { links },
        });

    } catch (error) {
        return handleError(res, error);
    }
};

// ==========================================
// 3. Revoke or restore relationship
// ==========================================

const updateParentStudentLinkStatus = async (req, res) => {

    if (!mongoose.isObjectIdOrHexString(req.params.linkId)) {
        return fail(
            res,
            400,
            "Invalid relationship ID."
        );
    }

    const parsed =
        updateParentStudentLinkStatusSchema.safeParse(req.body);

    if (!parsed.success) {
        return fail(
            res,
            400,
            "Invalid relationship status."
        );
    }

    const filter = {
        _id: req.params.linkId,
        organizationId: req.tenant.organizationId,
    };

    try {

        if (parsed.data.status === "active") {

            const existing = await ParentStudentLink.findOne(
                filter
            ).lean();

            if (!existing) {
                return fail(
                    res,
                    404,
                    "Relationship not found."
                );
            }

            if (!await eligiblePair(
                filter.organizationId,
                existing
            )) {
                return fail(
                    res,
                    409,
                    "Parent or student is no longer eligible."
                );
            }
        }

        const link = await ParentStudentLink.findOneAndUpdate(
            filter,
            {
                $set: {
                    status: parsed.data.status,
                },
            },
            {
                new: true,
                runValidators: true,
            }
        );

        if (!link) {
            return fail(
                res,
                404,
                "Relationship not found."
            );
        }

        return res.status(200).json({
            success: true,
            data: { link },
        });

    } catch (error) {
        return handleError(res, error);
    }
};

// ==========================================
// 4. Retrieve parent's linked children
// ==========================================

const getMyChildren = async (req, res) => {

    const {
        organizationId,
        membership,
    } = req.tenant;

    res.set("Cache-Control", "no-store");

    try {

        if (!await eligibleMember(
            organizationId,
            membership._id,
            "parent"
        )) {
            return fail(
                res,
                403,
                "Parent account is not eligible."
            );
        }

        const links = await ParentStudentLink.find({
            organizationId,
            parentMembershipId: membership._id,
            status: "active",
        })
            .select("studentMembershipId relationship")
            .lean();

        const students = await Membership.find({

            organizationId,

            _id: {
                $in: links.map(
                    link => link.studentMembershipId
                ),
            },

            roles: "student",
            status: "active",

        })
            .select("userId")
            .lean();

        const users = await User.find({

            _id: {
                $in: students.map(
                    student => student.userId
                ),
            },

            roles: "student",
            accountStatus: "active",

        })
            .select("firstName lastName")
            .lean();

        const studentMap = new Map(
            students.map(s => [String(s._id), s])
        );

        const userMap = new Map(
            users.map(u => [String(u._id), u])
        );

        const children = links.flatMap(link => {

            const student = studentMap.get(
                String(link.studentMembershipId)
            );

            const user = student &&
                userMap.get(String(student.userId));

            if (!user) return [];

            return [{
                studentMembershipId: student._id,
                firstName: user.firstName,
                lastName: user.lastName,
                relationship: link.relationship,
            }];
        });

        return res.status(200).json({
            success: true,
            data: { children },
        });

    } catch (error) {
        return handleError(res, error);
    }
};

module.exports = {
    createParentStudentLink,
    getParentStudentLinks,
    updateParentStudentLinkStatus,
    getMyChildren,
};