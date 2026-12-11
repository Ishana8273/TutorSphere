
const { z } = require("zod");

const objectId = z.string()
    .regex(/^[a-fA-F0-9]{24}$/);

const time = z.string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/);

const day = z.enum([
    "mon", "tue", "wed", "thu",
    "fri", "sat", "sun",
]);

const batchFields = {

    name: z.string().trim().min(2).max(100),

    code: z.string().trim()
        .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{1,19}$/)
        .transform(value => value.toUpperCase()),

    capacity: z.number().int().min(1).max(500),

    days: z.array(day)
        .min(1)
        .max(7)
        .refine(days =>
            new Set(days).size === days.length
        ),

    startTime: time,

    endTime: time,

    tutorMembershipId: objectId.nullable(),
};


const createBatchSchema = z.object({

    ...batchFields,

    courseId: objectId,

    tutorMembershipId: objectId.nullable().optional(),

}).strict().refine(

    data => data.endTime > data.startTime,

    {
        message: "End time must be after start time.",
        path: ["endTime"],
    }
);


const updateBatchSchema = z.object(batchFields)

    .partial()

    .strict()

    .refine(data => Object.keys(data).length > 0, {
        message: "At least one batch field is required.",
    })

    .refine(data => {

        if (
            data.startTime === undefined &&
            data.endTime === undefined
        ) {
            return true;
        }

        return (
            data.startTime !== undefined &&
            data.endTime !== undefined &&
            data.endTime > data.startTime
        );

    }, {
        message: "Provide both times, with end time after start time.",
        path: ["endTime"],
    });


const updateBatchStatusSchema = z.object({

    status: z.enum(["active", "archived"]),

}).strict();


module.exports = {
    createBatchSchema,
    updateBatchSchema,
    updateBatchStatusSchema,
};
