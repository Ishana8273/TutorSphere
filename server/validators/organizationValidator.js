
const { z } = require("zod");

const createOrganizationSchema = z.object({
    name: z.string().trim().min(2).max(100),
    type: z.enum(["solo", "institute"]),
}).strict();

module.exports = { createOrganizationSchema };