
const express = require("express");

const authenticateUser = require("../middleware/authMiddleware");
const requireTenant = require("../middleware/tenantMiddleware");

const authorizeOrganizationRoles = require(
    "../middleware/authorizeOrganizationRoles"
);

const {
    createOrganization,
    getMyOrganizations,
    getOrganizationDetails,
    getOrganizationMembers,
    updateMembershipStatus,
} = require("../controllers/organizationController");;

const {
    createInvitation,
    getMyInvitations,
    acceptInvitation,
    getOrganizationInvitations,
    cancelInvitation,
} = require("../controllers/invitationController");

const router = express.Router();

// Create organization
router.post(
    "/",
    authenticateUser,
    createOrganization
);

// List user's organizations
router.get(
    "/",
    authenticateUser,
    getMyOrganizations
);

// Invitation inbox — Static route first
router.get(
    "/invitations",
    authenticateUser,
    getMyInvitations
);

router.post(
    "/invitations/:invitationId/accept",
    authenticateUser,
    acceptInvitation
);

// Organization details — Dynamic route
router.get(
    "/:organizationId",
    authenticateUser,
    requireTenant,
    getOrganizationDetails
);

// List organization members
router.get(
    "/:organizationId/members",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("admin"),
    getOrganizationMembers
);

// Create invitation
router.post(
    "/:organizationId/invitations",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("admin"),
    createInvitation
);

router.get(
    "/:organizationId/invitations",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("admin"),
    getOrganizationInvitations
);

router.post(
    "/:organizationId/invitations/:invitationId/cancel",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("admin"),
    cancelInvitation
);

router.patch(
    "/:organizationId/members/:membershipId/status",
    authenticateUser,
    requireTenant,
    authorizeOrganizationRoles("admin"),
    updateMembershipStatus
);

module.exports = router;
