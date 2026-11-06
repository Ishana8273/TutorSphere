const authorizeRoles = (...allowedRoles) => {
    return (req,res,next) => {
        // Ensure authentication middleware has executed
        if(!req.user){
            return res.status(401).json({
                success: false,
                message: "Authentication required.",
            });
        }

        // Check whether user has at least one permitted role
        const hasPermission = req.user.roles.some((role)=>
            allowedRoles.includes(role)
        );

        if(!hasPermission) {
            return res.status(403).json({
                success: false,
                message: "You do not have permission to access this resource.",
            });
        }
        next();
    };
};

module.exports = authorizeRoles;
