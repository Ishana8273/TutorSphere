
const { z } = require("zod");


const deadline = z.string().refine(value => {

    if (!/^[1-9]\d{3}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) {
        return false;
    }

    const date = new Date(value);

    return Number.isFinite(date.getTime()) &&
        date.toISOString() === value;

}, {
    message: "Use a valid UTC ISO date and time.",
})
    .transform(value => new Date(value));


const fields = {

    title: z.string().trim().min(3).max(120),

    instructions: z.string().trim().min(1).max(10000),

    maxMarks: z.number().int().min(1).max(1000),

    dueAt: deadline,
};


const createAssignmentSchema = z.object(fields)
    .strict();


const updateAssignmentSchema = z.object(fields)
    .partial()
    .strict()
    .refine(data => Object.keys(data).length > 0, {
        message: "At least one assignment field is required.",
    });


const publishAssignmentSchema = z.object({})
    .strict();


module.exports = {
    createAssignmentSchema,
    updateAssignmentSchema,
    publishAssignmentSchema,
};
