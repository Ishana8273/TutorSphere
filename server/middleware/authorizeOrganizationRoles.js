
const validRoles = new Set([
    "admin",
    "tutor",
    "student",
    "parent",
]);

const authorizeOrganizationRoles = (...allowedRoles) => {

    if (
        !allowedRoles.length ||
        allowedRoles.some(role => !validRoles.has(role))
    ) {
        throw new Error("Invalid organization role configuration.");
    }

    return (req, res, next) => {

        const membership = req.tenant?.membership;

        if (
            membership?.status !== "active" ||
            !Array.isArray(membership.roles) ||
            !allowedRoles.some(
                role => membership.roles.includes(role)
            )
        ) {
            return res.status(403).json({
                success: false,
                message: "Insufficient organization permissions.",
            });
        }

        next();
    };
};

module.exports = authorizeOrganizationRoles;
