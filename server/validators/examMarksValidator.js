const { z } = require("zod");

const entry = z.object({

    studentMembershipId: z.string()
        .regex(/^[a-fA-F0-9]{24}$/)
        .transform(id => id.toLowerCase()),

    status: z.enum(["present", "absent"]),

    marks: z.number()
        .int()
        .min(0)
        .max(1000)
        .nullable(),

}).strict().refine(row =>
    row.status === "absent"
        ? row.marks === null
        : row.marks !== null,
    {
        message: "Absent requires null marks; present requires numeric marks.",
    }
);


const recordExamMarksSchema = z.object({

    marks: z.array(entry)
        .min(1)
        .max(500)
        .refine(rows =>
            new Set(
                rows.map(r => r.studentMembershipId)
            ).size === rows.length,
            {
                message: "Duplicate student membership IDs.",
            }
        ),

}).strict();


module.exports = {
    recordExamMarksSchema,
};