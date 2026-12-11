
const { z } = require("zod");

const courseFields = {
    name: z.string().trim().min(2).max(100),

    code: z.string().trim()
        .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{1,19}$/)
        .transform(code => code.toUpperCase()),

    description: z.string().trim().max(1000),
};

const createCourseSchema = z.object({
    ...courseFields,
    description: courseFields.description.default(""),
}).strict();

const updateCourseSchema = z.object(courseFields)
    .partial()
    .strict()
    .refine(data => Object.keys(data).length > 0, {
        message: "At least one course field is required.",
    });

const updateCourseStatusSchema = z.object({
    status: z.enum(["active", "archived"]),
}).strict();

module.exports = {
    createCourseSchema,
    updateCourseSchema,
    updateCourseStatusSchema,
};
