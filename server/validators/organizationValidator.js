
const { z } = require("zod");

const createOrganizationSchema = z.object({
    name: z.string().trim().min(2).max(100),
    type: z.enum(["solo", "institute"]),
}).strict();

const updateMembershipStatusSchema = z.object({
    status: z.enum(["active", "suspended"]),
}).strict();

module.exports = {
    createOrganizationSchema,
    updateMembershipStatusSchema,
};