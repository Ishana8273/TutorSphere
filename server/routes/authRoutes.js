
const express = require("express");

const {
    registerUser,
    loginUser,
    refreshUserToken,
    logoutUser,
    logoutAllSessions,
} = require("../controllers/authController");

const authenticateUser = require("../middleware/authMiddleware");

const {
    requireTrustedOrigin,
} = require("../middleware/requireTrustedOrigin");

const router = express.Router();

// Public routes
router.post("/register", registerUser);

router.post(
    "/login",
    requireTrustedOrigin,
    loginUser
);

router.post(
    "/refresh",
    requireTrustedOrigin,
    refreshUserToken
);

router.post(
    "/logout",
    requireTrustedOrigin,
    logoutUser
);

// Protected routes
router.post(
    "/logout-all",
    requireTrustedOrigin,
    authenticateUser,
    logoutAllSessions
);

router.get("/me", authenticateUser, (req, res) => {
    return res.status(200).json({
        success: true,
        message: "Authenticated user retrieved successfully",
        data: {
            user: req.user.toJSON(),
        },
    });
});

module.exports = router;
