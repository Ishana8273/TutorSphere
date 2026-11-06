const User = require("../models/User");
const Session = require("../models/Session");
const mongoose = require("mongoose");

const { hashPassword, comparePassword } = require("../utils/password");

const { registerSchema, loginSchema } = require("../validators/authValidator");

const {
  generateAccessToken,
  generateRefreshToken,
  verifyRefreshToken,
} = require("../utils/token");

const { hashToken, generateTokenFamily } = require("../utils/tokenHash");
const { success } = require("zod");

const registerUser = async (req, res) => {
  try {
    // 1. Validate incoming registration data
    const validation = registerSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "validation failed",
        errors: validation.error.issues.map((issue) => ({
          field: issue.path.join("."),
          message: issue.message,
        })),
      });
    }

    const { firstName, lastName, email, password, roles } = validation.data;

    //2. Hash the password
    const passwordHash = await hashPassword(password);

    //3. Create the user
    const user = await User.create({
      firstName,
      lastName,
      email,
      passwordHash,
      roles,
    });

    // 4. Send a safe response
    return res.status(201).json({
      success: true,
      message: "User registered successfully",
      data: {
        user: user.toJSON(),
      },
    });
  } catch (error) {
    // 5. Handle duplicate email
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "An account with this email already exists.",
      });
    }

    console.log("Registration error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to register user. Please try again later.",
    });
  }
};

const loginUser = async (req, res) => {
  try {
    // 1. Validate login request
    const validation = loginSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        success: false,
        message: "Validation failed",
        errors: validation.error.issues.map((issue) => ({
          field: issue.path.join("."),
          message: issue.message,
        })),
      });
    }

    const { email, password } = validation.data;

    // 2. Find user and explicitly retrieve passwordHash
    const user = await User.findOne({ email }).select("+passwordHash");

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password",
      });
    }

    // 3. Verify password
    const isPasswordValid = await comparePassword(password, user.passwordHash);

    if (!isPasswordValid) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password",
      });
    }

    // 4. Check account status
    if (user.accountStatus !== "active") {
      return res.status(403).json({
        success: false,
        message: "Your account is not active. Please contact support.",
      });
    }

    // 5. Generate a unique token family
    const tokenFamily = generateTokenFamily();

    // 6. Generate JWT tokens
    const accessToken = generateAccessToken(user);
    const refreshToken = generateRefreshToken(user, tokenFamily);

    //7. Hash refresh token
    const refreshTokenHash = hashToken(refreshToken);

    // 8. Decode refresh token to obtain expiry
    const decodeRefreshToken = require("jsonwebtoken").decode(refreshToken);

    // 9. Save session in MongoDB
    const session = await Session.create({
      userId: user._id,
      refreshTokenHash,
      tokenFamily,
      expiresAt: new Date(decodeRefreshToken.exp * 1000),
      userAgent: req.get("user-agent") || null,
      ipAddress: req.ip || null,
      lastUsedAt: new Date(),
    });

    // 10. Update last login
    user.lastLoginAt = new Date();
    await user.save();

    // 11. Return successful login
    return res.status(200).json({
      success: true,
      message: "Login successful",
      data: {
        user: user.toJSON(),
        tokens: {
          accessToken,
          refreshToken,
        },
        session: {
          id: session._id,
          expireAt: session.expiresAt,
        },
      },
    });
  } catch (error) {
    console.error("Login error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to login. Please try again later.",
    });
  }
};

const refreshUserToken = async (req, res) => {
    const refreshToken = req.body?.refreshToken;

    if(!refreshToken || typeof refreshToken !== "string") {
        return res.status(400).json({
            success: false,
            message: "Refresh token is required",

        });
    }

    let decoded;

    try {
        decoded = verify
    }
}


module.exports = {
  registerUser,
  loginUser,
};

// What this controller does:
// 1. Validates the request using Zod.
// 2. Rejects invalid registration data.
// 3. Hashes the password using bcrypt.
// 4. Creates a user in MongoDB.
// 5. Prevents duplicate email registration.
// 6. Never sends the password hash in the response.
