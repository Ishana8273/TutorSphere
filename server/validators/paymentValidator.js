
const { z } = require("zod");


const recordPaymentSchema = z.object({

    amountPaise: z.number()
        .int()
        .min(1)
        .max(100000000),

    method: z.enum([
        "cash",
        "upi",
        "bank_transfer"
    ]),

    requestId: z.string()
        .toLowerCase()
        .regex(
            /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
        ),

    reference: z.string()
        .trim()
        .toUpperCase()
        .regex(/^[A-Z0-9][A-Z0-9._/-]{2,79}$/)
        .optional()

}).strict().refine(

    v => v.method === "cash"
        ? v.reference === undefined
        : v.reference !== undefined,

    {
        message: "A non-cash payment requires a reference; cash must omit it."
    }

);


module.exports = {
    recordPaymentSchema
};

