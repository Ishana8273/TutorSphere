const mongoose = require("mongoose");
const { createService } = require("../services/notificationFeed");
const validators = require("../validators/notificationValidator");
const models = {
    Organization: require("../models/Organization"),
    Membership: require("../models/Membership"),
    User: require("../models/User"),
    ParentStudentLink: require("../models/ParentStudentLink"),
    Enrollment: require("../models/Enrollment"),
    Batch: require("../models/Batch"),
    Assignment: require("../models/Assignment"),
    Submission: require("../models/Submission"),
    ClassSession: require("../models/ClassSession"),
    Examination: require("../models/Examination"),
    GuardianRequest: require("../models/GuardianRequest"),
    Announcement: require("../models/Announcement"),
    Notification: require("../models/Notification"),
    NotificationPreference: require("../models/NotificationPreference")
};
const service = createService(models);

function respond(res, result) {
    return res.status(result.status).json({
        success: result.status < 400,
        ...(result.message ? { message: result.message } : {}),
        ...(result.data ? { data: result.data } : {})
    });
}

function handler(querySchema, bodySchema, work) {
    return async (req, res) => {
        res.set("Cache-Control", "no-store");
        const query = querySchema.safeParse(req.query);
        const body = bodySchema ? bodySchema.safeParse(req.body) : { success: true };
        if (!query.success || !body.success) {
            return respond(res, { status: 400, message: "Invalid notification request." });
        }
        try {
            const result = await mongoose.connection.transaction(async session => {
                const scope = await service.authenticate(req, query.data.role, session);
                if (!scope) return { status: 403, message: "Current notification role required." };
                return work(scope, query.data, body.data, req, session);
            }, { readConcern: { level: "snapshot" } });
            return respond(res, result);
        } catch (error) {
            if (error.code === 11000) {
                return respond(res, { status: 409, message: "Notification state changed. Reload before retrying." });
            }
            console.error("Notification operation failed:", error.name, error.code || "");
            return respond(res, { status: 500, message: "Unable to process notification request." });
        }
    };
}

const list = handler(validators.feedQuery, null, async (scope, query, _body, _req, session) => {
    const result = await service.feed(scope, session);
    if (!result.data) return result;
    const { rows, ...meta } = result.data;
    const selected = query.unread ? rows.filter(row => !row.readAt) : rows;
    const start = (query.page - 1) * 20;
    return {
        status: 200, data: {
            ...meta, notifications: selected.slice(start, start + 20),
            page: query.page, hasMore: selected.length > start + 20
        }
    };
});
const markRead = handler(validators.roleQuery, validators.mark,
    (scope, _query, body, _req, session) => service.markRead(scope, body.keys, session));
const markAll = handler(validators.roleQuery, validators.empty,
    (scope, _query, _body, _req, session) => service.markRead(scope, null, session));
const savePreferences = handler(validators.roleQuery, validators.preferences,
    (scope, _query, body, _req, session) => service.savePreferences(scope, body, session));
const publish = handler(validators.roleQuery, validators.announcement,
    (scope, _query, body, _req, session) => service.publish(scope, body, session));
const management = handler(validators.roleQuery, null,
    (scope, _query, _body, _req, session) => service.management(scope, session));
const archive = handler(validators.roleQuery, validators.empty,
    (scope, _query, _body, req, session) => {
        const parsed = validators.objectId.safeParse(req.params.announcementId);
        if (!parsed.success) return { status: 400, message: "Invalid announcement ID." };
        return service.archive(scope, parsed.data, session);
    });

module.exports = { list, markRead, markAll, savePreferences, publish, management, archive };
