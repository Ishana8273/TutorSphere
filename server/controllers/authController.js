const User = require("../models/User");
const Session = require("../models/Session");
const mongoose = require("mongoose");

const { hashPassword, comparePassword } = require("../utils/password");

const { registerSchema, loginSchema } = require("../validators/authValidator");

const {
    REFRESH_COOKIE_NAME,
    setRefreshCookie,
    clearRefreshCookie,
} = require("../utils/refreshCookie");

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
    setRefreshCookie(res, refreshToken, session.expiresAt);

    // 11. Return successful login
    return res.status(200).json({
      success: true,
      message: "Login successful",
      data: {
        user: user.toJSON(),
        tokens: {
          accessToken,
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
  // 1. Extract and validate refresh token
  const refreshToken = req.cookies?.[REFRESH_COOKIE_NAME];

  if (
    typeof refreshToken !== "string" ||
    !refreshToken.trim()
  ) {
    return res.status(400).json({
      success: false,
      message: "Refresh token is required.",
    });
  }

  // 2. Verify refresh token
  let decoded;

  try {
    decoded = verifyRefreshToken(refreshToken);
  } catch (error) {
    return res.status(401).json({
      success: false,
      message: "Invalid or expired refresh token.",
    });
  }

  // 3. Validate token claims
  if (
    !decoded ||
    typeof decoded.sub !== "string" ||
    !mongoose.isValidObjectId(decoded.sub) ||
    typeof decoded.tokenFamily !== "string" ||
    !decoded.tokenFamily ||
    typeof decoded.jti !== "string" ||
    !decoded.jti ||
    !Number.isFinite(decoded.exp)
  ) {
    return res.status(401).json({
      success: false,
      message: "Invalid refresh token claims.",
    });
  }

  // 4. Hash incoming refresh token
  const oldTokenHash = hashToken(refreshToken);

  let mongoSession;
  let observedActiveSession = false;

  const failure = (status, message) => ({
    status,
    body: {
      success: false,
      message,
    },
  });

  try {
    // 5. Start MongoDB session
    mongoSession = await mongoose.startSession();

    // 6. Start transaction
    const result = await mongoSession.withTransaction(
      async () => {
        const now = new Date();

        if (decoded.exp * 1000 <= now.getTime()) {
          return failure(401, "Refresh token has expired.");
        }

        // 7. Find existing refresh session
        const oldSession = await Session.findOne({
          userId: decoded.sub,
          refreshTokenHash: oldTokenHash,
          tokenFamily: decoded.tokenFamily,
        }).session(mongoSession);

        if (!oldSession) {
          return failure(401, "Invalid refresh session.");
        }

        // 8. Check session expiration
        if (oldSession.expiresAt <= now) {
          return failure(401, "Session has expired.");
        }

        // 9. Handle revoked token and token reuse
        if (oldSession.revokedAt) {
          if (
            observedActiveSession &&
            oldSession.replacedBySessionId
          ) {
            return failure(
              409,
              "Session was already refreshed."
            );
          }

          if (oldSession.replacedBySessionId) {
            await Session.updateMany(
              {
                userId: oldSession.userId,
                tokenFamily: oldSession.tokenFamily,
                revokedAt: null,
              },
              {
                $set: {
                  revokedAt: now,
                },
              },
              {
                session: mongoSession,
              }
            );
          }

          return failure(
            401,
            "Refresh session revoked. Please login again."
          );
        }

        observedActiveSession = true;

        // 10. Retrieve associated user
        const user = await User.findById(
          oldSession.userId
        ).session(mongoSession);

        if (!user) {
          return failure(401, "User account not found.");
        }

        // 11. Check user account status
        if (user.accountStatus !== "active") {
          return failure(
            403,
            "Your account is not active."
          );
        }

        // 12. Generate replacement tokens
        const accessToken = generateAccessToken(user);

        const replacementToken = generateRefreshToken(
          user,
          oldSession.tokenFamily
        );

        // 13. Hash replacement refresh token
        const replacementHash = hashToken(
          replacementToken
        );

        const replacementClaims =
          require("jsonwebtoken").decode(
            replacementToken
          );

        const replacementId =
          new mongoose.Types.ObjectId();

        // 14. Revoke existing session
        const revoked = await Session.findOneAndUpdate(
          {
            _id: oldSession._id,
            revokedAt: null,
            expiresAt: { $gt: now },
          },
          {
            $set: {
              revokedAt: now,
              lastUsedAt: now,
              replacedBySessionId: replacementId,
            },
          },
          {
            session: mongoSession,
            returnDocument: "after",
          }
        );

        if (!revoked) {
          return failure(
            409,
            "Session could not be refreshed."
          );
        }

        // 15. Create replacement session
        const [replacement] = await Session.create(
          [
            {
              _id: replacementId,
              userId: user._id,
              refreshTokenHash: replacementHash,
              tokenFamily: oldSession.tokenFamily,
              expiresAt: new Date(
                replacementClaims.exp * 1000
              ),
              userAgent: req.get("user-agent") || null,
              ipAddress: req.ip || null,
              lastUsedAt: now,
            },
          ],
          {
            session: mongoSession,
          }
        );

        // 16. Prepare successful response
        return {
          status: 200,
          body: {
            success: true,
            message: "Token refreshed successfully.",
            data: {
              user: user.toJSON(),
              tokens: {
                accessToken,
                refreshToken: replacementToken,
              },
              session: {
                id: replacement._id,
                expireAt: replacement.expiresAt,
              },
            },
          },
        };
      }
    );

    // 17. Return response after transaction commits
    if (result.status === 200) {
    const tokens = result.body.data.tokens;

    setRefreshCookie(
        res,
        tokens.refreshToken,
        result.body.data.session.expireAt
    );

    delete tokens.refreshToken;
}

return res.status(result.status).json(result.body);

  } catch (error) {
    console.error(
      "Refresh token error:",
      error.name,
      error.code || ""
    );

    return res.status(500).json({
      success: false,
      message: "Unable to refresh session. Please login again.",
    });

  } finally {
    // 18. Close MongoDB session
    if (mongoSession) {
      await mongoSession.endSession().catch(() => {
        console.error("Unable to close MongoDB session.");
      });
    }
  }
};


const logoutUser = async (req, res) => {
  const refreshToken = req.cookies?.[REFRESH_COOKIE_NAME];

  // 1. Validate incoming token
  if (typeof refreshToken !== "string" || !refreshToken.trim()) {
    return res.status(400).json({
      success: false,
      message: "Refresh token is required.",
    });
  }

  // 2. Verify refresh token
  let decoded;

  try {
    decoded = verifyRefreshToken(refreshToken);
  } catch (error) {
    return res.status(401).json({
      success: false,
      message: "Invalid or expired refresh token.",
    });
  }

  // 3. Validate token claims
  if (
    !decoded ||
    typeof decoded.sub !== "string" ||
    !mongoose.isValidObjectId(decoded.sub) ||
    typeof decoded.tokenFamily !== "string" ||
    !decoded.tokenFamily ||
    typeof decoded.jti !== "string" ||
    !decoded.jti ||
    !Number.isFinite(decoded.exp)
  ) {
    return res.status(401).json({
      success: false,
      message: "Invalid refresh token claims.",
    });
  }

  let mongoSession;

  try {
    // 4. Hash refresh token
    const tokenHash = hashToken(refreshToken);

    // 5. Start MongoDB session
    mongoSession = await mongoose.startSession();

    // 6. Execute transaction
    const found = await mongoSession.withTransaction(async () => {
      const now = new Date();

      if (decoded.exp * 1000 <= now.getTime()) {
        return false;
      }

      const session = await Session.findOne({
        userId: decoded.sub,
        refreshTokenHash: tokenHash,
        tokenFamily: decoded.tokenFamily,
        expiresAt: { $gt: now },
      }).session(mongoSession);

      if (!session) {
        return false;
      }

      // 7. Revoke current login family
      await Session.updateMany(
        {
          userId: session.userId,
          tokenFamily: session.tokenFamily,
          revokedAt: null,
        },
        {
          $set: {
            revokedAt: now,
          },
        },
        {
          session: mongoSession,
        }
      );

      return true;
    });

    if (!found) {
      return res.status(401).json({
        success: false,
        message: "Invalid refresh session.",
      });
    }

    // 8. Return successful response
    clearRefreshCookie(res);

    return res.status(200).json({
      success: true,
      message: "Logged out successfully.",
    });

  } catch (error) {
    console.error(
      "Logout error:",
      error.name,
      error.code || ""
    );

    return res.status(500).json({
      success: false,
      message: "Unable to log out. Please try again.",
    });

  } finally {
    // 9. Close MongoDB session
    if (mongoSession) {
      await mongoSession.endSession().catch(() => {
        console.error("Unable to close MongoDB session.");
      });
    }
  }
};


const logoutAllSessions = async (req, res) => {
  let mongoSession;

  try {
    const userId = req.user._id;

    mongoSession = await mongoose.startSession();

    const result = await mongoSession.withTransaction(
      async () => {
        const now = new Date();

        return await Session.updateMany(
          {
            userId,
            revokedAt: null,
            expiresAt: { $gt: now },
          },
          {
            $set: {
              revokedAt: now,
            },
          },
          {
            session: mongoSession,
          }
        );
      }
    );

    clearRefreshCookie(res);

    return res.status(200).json({
      success: true,
      message: "Logged out from all devices successfully.",
      data: {
        revokedSessions: result.modifiedCount,
      },
    });

  } catch (error) {
    console.error(
      "Logout all sessions error:",
      error.name,
      error.code || ""
    );

    return res.status(500).json({
      success: false,
      message: "Unable to log out from all devices.",
    });

  } finally {
    if (mongoSession) {
      await mongoSession.endSession().catch(() => {
        console.error("Unable to close MongoDB session.");
      });
    }
  }
};


module.exports = {
  registerUser,
  loginUser,
  refreshUserToken,
  logoutUser,
  logoutAllSessions,
};

// What this controller does:
// 1. Validates the request using Zod.
// 2. Rejects invalid registration data.
// 3. Hashes the password using bcrypt.
// 4. Creates a user in MongoDB.
// 5. Prevents duplicate email registration.
// 6. Never sends the password hash in the response.
