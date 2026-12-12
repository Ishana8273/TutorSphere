const { z } = require("zod");


const objectId = z.string()
    .regex(/^[a-fA-F0-9]{24}$/)
    .transform(v => v.toLowerCase());


const month = z.string()
    .regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/);


const dueDate = z.string().refine(v => {

    if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(v)) {
        return false;
    }

    const d = new Date(v + "T00:00:00.000Z");

    return Number.isFinite(d.getTime()) &&
        d.toISOString().slice(0, 10) === v;

}, {
    message: "Use a valid YYYY-MM-DD date."
});


const createInvoiceSchema = z.object({

    feeStructureId: objectId,

    studentMembershipId: objectId,

    billingPeriod: month.optional(),

    dueDate,

}).strict().refine(v =>
    !v.billingPeriod ||
    v.dueDate >= v.billingPeriod + "-01",
    {
        message: "Due date cannot precede the billing month.",
    }
);


const configureInvoiceTermsSchema = z.object({

    discountAmountPaise: z.number()
        .int()
        .min(0)
        .max(99999999)
        .default(0),

    discountReason: z.string()
        .trim()
        .min(3)
        .max(500)
        .optional(),

    installments: z.array(

        z.object({

            dueDate,

            amountPaise: z.number()
                .int()
                .min(1)
                .max(100000000),

        }).strict()

    ).max(12).default([]),

}).strict().refine(v =>

    (v.discountAmountPaise > 0) ===
        (v.discountReason !== undefined) &&

    v.installments.length !== 1 &&

    (
        v.discountAmountPaise > 0 ||
        v.installments.length >= 2
    ) &&

    v.installments.every(
        (row, i) =>
            i === 0 ||
            row.dueDate > v.installments[i - 1].dueDate
    ),

    {
        message: "Supply a reason for discounts and/or at least two installments in increasing date order.",
    }
);


module.exports = {

    createInvoiceSchema,

    configureInvoiceTermsSchema

};