const { z } = require("zod");
const { instituteProfileSchema } = require("./profileInputValidator");

const createOrganizationSchema = z.object({
    name: z.string().trim().min(2).max(100),
    type: z.enum(["solo", "institute"]),
    instituteProfile: instituteProfileSchema.partial().optional()
}).strict().superRefine((data, ctx) => {
    if (data.type !== "institute" && data.instituteProfile !== undefined) {
        ctx.addIssue({
            code: "custom",
            path: ["instituteProfile"],
            message: "Institute details require an institute workspace."
        });
    }
});

const updateMembershipStatusSchema = z.object({
    status: z.enum(["active", "suspended"])
}).strict();

module.exports = {
    createOrganizationSchema,
    updateMembershipStatusSchema
};
