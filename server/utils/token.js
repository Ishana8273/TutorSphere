const jwt = require("jsonwebtoken");
const crypto = require("crypto");

// Generate Access Token
const generateAccessToken = (user) => {
    return jwt.sign(
        {
            sub: user._id.toString(),
            authVersion: user.authVersion ?? 0,
            roles: user.roles,
        },
        process.env.ACCESS_TOKEN_SECRET,
        {
            expiresIn: process.env.ACCESS_TOKEN_EXPIRES_IN || "15m",
            issuer: "tutorsphere-api",
            audience: "tutorsphere-client",
            jwtid: crypto.randomUUID(),
        }
    );
};

// Generate Refresh Token
const generateRefreshToken = (user, tokenFamily) => {

    if (!tokenFamily) {
        throw new Error("Token family is required");
    }
    return jwt.sign(
        {
            sub: user._id.toString(),
            authVersion: user.authVersion ?? 0,
            tokenFamily,
        },
        process.env.REFRESH_TOKEN_SECRET,
        {
            expiresIn: process.env.REFRESH_TOKEN_EXPIRES_IN || "7d",
            issuer: "tutorsphere-api",
            audience: "tutorsphere-client",
            jwtid: crypto.randomUUID(),
        }
    );
};

// Verify Access Token
const verifyAccessToken = (token) => {
    return jwt.verify(token, process.env.ACCESS_TOKEN_SECRET, {
        issuer: "tutorsphere-api",
        audience: "tutorsphere-client",
        algorithms: ["HS256"],
    });
};

// Verify Refresh Token
const verifyRefreshToken = (token) => {
    return jwt.verify(token, process.env.REFRESH_TOKEN_SECRET, {
        issuer: "tutorsphere-api",
        audience: "tutorsphere-client",
        algorithms: ["HS256"],
    });
};

// Tokens issued before this upgrade belong to version zero.
function hasCurrentAuthVersion(decoded, user) {
    const claim = decoded.authVersion === undefined ? 0 : decoded.authVersion;
    const current = user.authVersion ?? 0;

    return Number.isSafeInteger(claim) && claim >= 0 && claim === current;
}

module.exports = {
    hasCurrentAuthVersion,
    generateAccessToken,
    generateRefreshToken,
    verifyAccessToken,
    verifyRefreshToken,
};


// Token	         Purpose	                           Expiration
// Access token	    Authorizes API requests                15 minutes
// Refresh token	Used to obtain a new access token	     7 days

// sub: identifies the user.

// roles: identifies the user's global roles.

// issuer: identifies the token issuer.

// audience: identifies the intended application.

// Token	         Purpose	                           Expiration
// Access token	    Authorizes API requests                15 minutes
// Refresh token	Used to obtain a new access token	     7 days

// sub: identifies the user.

// roles: identifies the user's global roles.

// issuer: identifies the token issuer.

// audience: identifies the intended application.