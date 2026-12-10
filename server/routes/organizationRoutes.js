
const express = require("express");

const authenticateUser = require("../middleware/authMiddleware");

const {
    createOrganization,
    getMyOrganizations,
} = require("../controllers/organizationController");

const router = express.Router();

// Create organization
router.post(
    "/",
    authenticateUser,
    createOrganization
);

// Retrieve user's organizations
router.get(
    "/",
    authenticateUser,
    getMyOrganizations
);

module.exports = router;
