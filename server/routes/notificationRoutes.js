const express = require("express");
const { rateLimit } = require("express-rate-limit");
const {
    list, markRead, markAll, savePreferences, publish, management, archive
} = require("../controllers/notificationController");

const router = express.Router({ mergeParams: true });
router.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
});
const publishLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: (_req, res) => res.status(429).json({
        success: false, message: "Too many announcement requests. Try again later."
    })
});
// Parent router authenticates and resolves current tenant before entering.
router.get("/", list);
router.patch("/read", markRead);
router.patch("/read-all", markAll);
router.patch("/preferences", savePreferences);
router.get("/announcements", management);
router.post("/announcements", publishLimit, publish);
router.patch("/announcements/:announcementId/archive", archive);
module.exports = router;
