
const clientOrigin =
  process.env.CLIENT_ORIGIN ||
  (process.env.NODE_ENV === "production"
    ? ""
    : "http://localhost:5173");

if (
  !clientOrigin ||
  new URL(clientOrigin).origin !== clientOrigin ||
  (
    process.env.NODE_ENV === "production" &&
    !clientOrigin.startsWith("https://")
  )
) {
  throw new Error("Configure a valid CLIENT_ORIGIN.");
}

const requireTrustedOrigin = (req, res, next) => {
  res.set("Cache-Control", "no-store");

  if (req.get("Origin") !== clientOrigin) {
    return res.status(403).json({
      success: false,
      message: "Untrusted request origin.",
    });
  }

  next();
};

module.exports = {
  clientOrigin,
  requireTrustedOrigin,
};

