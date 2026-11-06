const express = require("express");

const authenticateUser = require("../middleware/authMiddleware");
const authorizeRoles = require("../middleware/authorizeRoles");
const { success } = require("zod");

const router = express.Router();

//Student-on;y route
router.get(
    "/student",
    authenticateUser,
    authorizeRoles("student"),
        (req,res)=> {
            return res.status(200).json({
                success: true,
                message: "Welcome to the Student Dashboard",
                data: {
                    user: req.user.email,
                    role: "student",
                },
            });
        }
    );

    // Parent-only route
    router.get(
        "/parent",
        authenticateUser,
        authorizeRoles("parent"),
        (req,res) => {
            return res.status(200).json({
                success: true,
                message: "Welcome to Parent Dashboard",
                data: {
                    user: req.user.email,
                    role: "parent",
                },
            });
        }
    );
    router.get(
        "/tutor",
        authenticateUser,
        authorizeRoles("tutor"),
        (req, res) => {
            return res.status(200).json({
                success: true,
                message: "Welcomwe to the Tutor Dashboard",
                data: {
                    user: req.user.email,
                    role: "tutor",
                },
            });
        }
);

module.exports = router;
