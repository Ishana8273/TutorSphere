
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

const {
    registrationLimit,
    verificationLimit,
    resendLimit,
    verifyEmail,
    resendVerification
} = require("../controllers/emailVerificationController");

const {
    requestResetLimit,
    resetPasswordLimit,
    requestPasswordReset,
    resetPassword
} = require("../controllers/passwordResetController");

const {
    getMyProfile,
    updateMyRoleProfile
} = require("../controllers/profileController");
const {
    addAccountRoleLimit,
    addAccountRole
} = require("../controllers/accountRoleController");

const router = express.Router();

// Public routes
router.post(
    "/register",
    registrationLimit,
    registerUser
);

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

// Verify registered email and activate account

router.post(
    "/verify-email",
    requireTrustedOrigin,
    verificationLimit,
    verifyEmail
);


// Resend email verification code

router.post(
    "/resend-verification",
    requireTrustedOrigin,
    resendLimit,
    resendVerification
);

// Request password reset OTP.

router.post(
    "/forgot-password",
    requireTrustedOrigin,
    requestResetLimit,
    requestPasswordReset
);


// Verify OTP and change password.

router.post(
    "/reset-password",
    requireTrustedOrigin,
    resetPasswordLimit,
    resetPassword
);

// Retrieve personal profile.

router.get(
    "/profile",
    authenticateUser,
    getMyProfile
);


// Update role-specific personal profile.

router.patch(
    "/profile/:role",
    requireTrustedOrigin,
    authenticateUser,
    updateMyRoleProfile
);

// Add another account role.

router.post(
    "/roles",
    requireTrustedOrigin,
    authenticateUser,
    addAccountRoleLimit,
    addAccountRole
);

module.exports = router;
