
const { z } = require("zod");

const createEnrollmentSchema = z.object({

    studentMembershipId: z.string()
        .regex(/^[a-fA-F0-9]{24}$/),

}).strict();


const updateEnrollmentStatusSchema = z.object({

    status: z.enum(["active", "withdrawn"]),

}).strict();


module.exports = {
    createEnrollmentSchema,
    updateEnrollmentStatusSchema,
};
