const User = require("../models/User");
const { verifyAccessToken, hasCurrentAuthVersion } = require("../utils/token");

const authenticateUser = async (req, res, next) => {
    try {
        // 1. Read Authorization header
        const authHeader = req.headers.authorization;

        if (!authHeader || !authHeader.startsWith("Bearer ")) {
            return res.status(401).json({
                success: false,
                message: "Authentication required. Please provide an access token.",
            });
        }

        // 2. Extract token
        const accessToken = authHeader.split(" ")[1];

        if (!accessToken) {
            return res.status(401).json({
                success: false,
                message: "Access token is missing.",
            });
        }

        // 3. Verify JWT
        const decoded = verifyAccessToken(accessToken);

        // 4. Find user in database
        const user = await User.findById(decoded.sub);

        if (!user) {
            return res.status(401).json({
                success: false,
                message: "User account not found.",
            });
        }

        if (!hasCurrentAuthVersion(decoded, user)) {
            return res.status(401).json({
                success: false,
                message: "Session expired. Please sign in again.",
            });
        }

        // 5. Check account status
        if (user.accountStatus !== "active") {
            return res.status(403).json({
                success: false,
                message: "Your account is not active.",
            });
        }

        // 6. Attach user to request
        req.user = user;

        // 7. Continue to next middleware/controller
        next();

    } catch (error) {
        if (
            error.name === "TokenExpiredError" ||
            error.name === "JsonWebTokenError" ||
            error.name === "NotBeforeError"
        ) {
            return res.status(401).json({
                success: false,
                message: "Invalid or expired access token.",
            });
        }

        console.error("Authentication middleware error:", error);

        return res.status(500).json({
            success: false,
            message: "Authentication failed. Please try again later.",
        });
    }
};

module.exports = authenticateUser;