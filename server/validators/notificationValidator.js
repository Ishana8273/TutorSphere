const { z } = require("zod");

const role = z.enum(["admin", "tutor", "student", "parent"]);
const objectId = z.string().regex(/^[a-fA-F0-9]{24}$/).transform(v => v.toLowerCase());
const roleQuery = z.object({ role }).strict();
const feedQuery = z.object({
    role,
    unread: z.enum(["true", "false"]).default("false").transform(v => v === "true"),
    page: z.string().regex(/^[1-5]$/).default("1").transform(Number)
}).strict();
const key = z.string().regex(/^[a-f0-9]{64}$/);
const mark = z.object({
    keys: z.array(key).min(1).max(100).refine(v => new Set(v).size === v.length)
}).strict();
const empty = z.object({}).strict();
const preferences = z.object({
    assignments: z.boolean(), attendance: z.boolean(), examinations: z.boolean(),
    announcements: z.boolean(), reminders: z.boolean()
}).strict();
const announcement = z.object({
    requestId: z.string().toLowerCase().regex(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/),
    title: z.string().trim().min(3).max(120),
    body: z.string().trim().min(1).max(1500),
    batchId: objectId.nullable(),
    audienceRoles: z.array(role).min(1).max(4)
        .refine(v => new Set(v).size === v.length).transform(v => [...v].sort())
}).strict();
module.exports = { roleQuery, feedQuery, mark, empty, preferences, announcement, objectId };
