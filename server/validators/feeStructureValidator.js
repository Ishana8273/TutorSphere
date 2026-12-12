
const { z } = require("zod");

const component = z.object({

    name: z.string()
        .trim()
        .min(2)
        .max(100),

    amountPaise: z.number()
        .int()
        .min(1)
        .max(10000000),

}).strict();

const components = z.array(component)

    .min(1)
    .max(20)

    .refine(rows =>

        new Set(
            rows.map(r => r.name.toLowerCase())
        ).size === rows.length &&

        rows.reduce(
            (sum, r) => sum + r.amountPaise,
            0
        ) <= 100000000,

        {
            message: "Component names must be unique and total must not exceed 100000000 paise.",
        }
    );

const fields = {

    name: z.string()
        .trim()
        .min(3)
        .max(120),

    code: z.string()
        .trim()
        .toUpperCase()
        .regex(/^[A-Z0-9][A-Z0-9_-]{1,19}$/),

    frequency: z.enum([
        "one_time",
        "monthly",
    ]),

    components,

};

const createFeeStructureSchema =
    z.object(fields).strict();

const updateFeeStructureSchema =
    z.object(fields)
        .partial()
        .strict()
        .refine(
            data => Object.keys(data).length > 0,
            {
                message: "At least one field is required.",
            }
        );

const changeFeeStructureStatusSchema = z.object({

    status: z.enum([
        "active",
        "archived",
    ]),

}).strict();

module.exports = {

    createFeeStructureSchema,

    updateFeeStructureSchema,

    changeFeeStructureStatusSchema,

};