
const express = require("express");

const {
    registerUser,
    loginUser,
    refreshUserToken,
} = require("../controllers/authController");

const authenticateUser = require("../middleware/authMiddleware");

const router = express.Router();

// Public routes
router.post("/register", registerUser);
router.post("/login", loginUser);
router.post("/refresh", refreshUserToken);

// Protected route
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