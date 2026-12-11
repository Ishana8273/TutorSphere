
const { z } = require("zod");

const objectId = z.string()
    .regex(/^[a-fA-F0-9]{24}$/);

const createParentStudentLinkSchema = z.object({

    parentMembershipId: objectId,

    studentMembershipId: objectId,

    relationship: z.enum(["parent", "guardian"]),

}).strict().refine(
    data =>
        data.parentMembershipId.toLowerCase() !==
        data.studentMembershipId.toLowerCase(),
    {
        message: "Parent and student must be different memberships.",
    }
);

const updateParentStudentLinkStatusSchema = z.object({

    status: z.enum(["active", "revoked"]),

}).strict();

module.exports = {
    createParentStudentLinkSchema,
    updateParentStudentLinkStatusSchema,
};