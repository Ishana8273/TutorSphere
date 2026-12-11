
const { z } = require("zod");


const markAttendanceSchema = z.object({

    marks: z.array(

        z.object({

            studentMembershipId: z.string()
                .regex(/^[a-fA-F0-9]{24}$/)
                .transform(id => id.toLowerCase()),

            status: z.enum([
                "present",
                "absent",
                "late",
                "excused",
            ]),

        }).strict()

    )
        .min(1)
        .max(500)
        .refine(
            marks => new Set(
                marks.map(m => m.studentMembershipId)
            ).size === marks.length,

            {
                message: "Duplicate student marks are not allowed.",
            }
        ),

}).strict();


const finalizeAttendanceSchema = z.object({})
    .strict();


module.exports = {
    markAttendanceSchema,
    finalizeAttendanceSchema,
};

