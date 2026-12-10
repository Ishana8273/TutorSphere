
const { z } = require("zod");

const createInvitationSchema = z.object({
    email: z.string()
        .trim()
        .max(254)
        .email()
        .transform(email => email.toLowerCase()),

    role: z.enum(["tutor", "student", "parent"]),

}).strict();

module.exports = { createInvitationSchema };
