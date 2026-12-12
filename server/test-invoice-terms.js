
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const Invoice = require("./models/Invoice");

const {
    createInvoiceSchema,
    configureInvoiceTermsSchema: schema
} = require("./validators/invoiceValidator");

const {
    validTerms,
    invoiceFinancials
} = require("./utils/invoiceTerms");


const id = () => new mongoose.Types.ObjectId();


const fixture = {
    organizationId: id(),
    batchId: id(),
    studentMembershipId: id(),
    feeStructureId: id(),

    feeName: "Tuition",
    feeCode: "FEE-TEST",
    frequency: "monthly",
    billingKey: "2026-12",
    dueDate: "2026-12-31",
    currency: "INR",

    components: [
        { name: "Tuition", amountPaise: 225000 },
        { name: "Materials", amountPaise: 50000 }
    ],

    totalAmountPaise: 275000,
    amountPaidPaise: 0,
    issuedAt: new Date(),
    issuedBy: id()
};


const plan = [
    {
        dueDate: "2026-12-20",
        amountPaise: 125000
    },
    {
        dueDate: "2027-01-10",
        amountPaise: 125000
    }
];


const input = {
    discountAmountPaise: 25000,
    discountReason: "Test concession",
    installments: plan
};


const audit = {
    configuredAt: new Date(),
    configuredBy: id()
};


const terms = {
    ...input,
    ...audit
};


let passed = 0;


async function check(name, fn) {
    await fn();
    passed++;
    console.log("PASS", name);
}


(async () => {

    await check(
        "legacy document, unchanged gross balance",
        async () => {

            const doc = new Invoice(fixture);

            await doc.validate();

            assert.equal(doc.terms, undefined);

            assert.deepEqual(invoiceFinancials(doc), {
                discountAmountPaise: 0,
                payableAmountPaise: 275000,
                balancePaise: 275000,
                effectiveDueDate: "2026-12-31",
                status: "unpaid"
            });
        }
    );


    await check(
        "valid discount plus installments",
        async () => {

            const doc = new Invoice({
                ...fixture,
                terms
            });

            await doc.validate();

            assert.deepEqual(invoiceFinancials(doc), {
                discountAmountPaise: 25000,
                payableAmountPaise: 250000,
                balancePaise: 250000,
                effectiveDueDate: "2027-01-10",
                status: "unpaid"
            });

            assert.equal(doc.totalAmountPaise, 275000);
            assert.equal(doc.dueDate, "2026-12-31");
        }
    );


    await check("discount only", async () => {

        const parsed = schema.parse({
            discountAmountPaise: 25000,
            discountReason: "Test concession"
        });

        const doc = new Invoice({
            ...fixture,
            terms: { ...parsed, ...audit }
        });

        await doc.validate();

        assert.equal(
            invoiceFinancials(doc).effectiveDueDate,
            fixture.dueDate
        );
    });


    await check("installments only", async () => {

        const parsed = schema.parse({
            installments: [
                {
                    dueDate: "2026-12-20",
                    amountPaise: 125000
                },
                {
                    dueDate: "2027-01-10",
                    amountPaise: 150000
                }
            ]
        });

        const doc = new Invoice({
            ...fixture,
            terms: { ...parsed, ...audit }
        });

        await doc.validate();

        assert.equal(
            invoiceFinancials(doc).payableAmountPaise,
            275000
        );
    });


    const invalidPayloads = {

        "empty payload": {},

        "fractional discount": {
            ...input,
            discountAmountPaise: 1.5
        },

        "negative discount": {
            ...input,
            discountAmountPaise: -1
        },

        "missing reason": {
            discountAmountPaise: 25000
        },

        "reason without discount": {
            ...input,
            discountAmountPaise: 0
        },

        "one installment": {
            ...input,
            installments: [plan[0]]
        },

        "duplicate dates": {
            ...input,
            installments: [
                plan[0],
                {
                    ...plan[1],
                    dueDate: plan[0].dueDate
                }
            ]
        },

        "reverse dates": {
            ...input,
            installments: [...plan].reverse()
        },

        "impossible date": {
            ...input,
            installments: [
                {
                    ...plan[0],
                    dueDate: "2026-12-32"
                },
                plan[1]
            ]
        },

        "fractional installment": {
            ...input,
            installments: [
                {
                    ...plan[0],
                    amountPaise: 0.5
                },
                plan[1]
            ]
        },

        "zero installment": {
            ...input,
            installments: [
                {
                    ...plan[0],
                    amountPaise: 0
                },
                plan[1]
            ]
        },

        "13 installments": {
            ...input,
            installments: Array.from(
                { length: 13 },
                (_, i) => ({
                    dueDate: `2027-01-${String(i + 1).padStart(2, "0")}`,
                    amountPaise: 1
                })
            )
        },

        "audit injection": {
            ...input,
            configuredBy: String(id())
        },

        "payment injection": {
            ...input,
            amountPaidPaise: 1
        },

        "nested field injection": {
            ...input,
            installments: [
                {
                    ...plan[0],
                    status: "paid"
                },
                plan[1]
            ]
        }

    };


    for (const [name, payload] of Object.entries(invalidPayloads)) {

        await check(name, () =>
            assert.equal(
                schema.safeParse(payload).success,
                false
            )
        );
    }


    const invalidTerms = {

        "full waiver forbidden": {
            discountAmountPaise: 275000,
            installments: []
        },

        "discount exceeds gross": {
            discountAmountPaise: 275001,
            installments: []
        },

        "installment sum mismatch": {
            installments: [
                plan[0],
                {
                    ...plan[1],
                    amountPaise: 125001
                }
            ]
        },

        "date before billing month": {
            installments: [
                {
                    ...plan[0],
                    dueDate: "2026-11-30"
                },
                plan[1]
            ]
        }

    };


    for (const [name, changes] of Object.entries(invalidTerms)) {

        await check(name, async () => {

            const bad = {
                ...terms,
                ...changes
            };

            assert.equal(
                validTerms(fixture, bad),
                false
            );

            await assert.rejects(
                new Invoice({
                    ...fixture,
                    terms: bad
                }).validate()
            );
        });
    }


    await check("missing audit rejected by model", () =>

        assert.rejects(
            new Invoice({
                ...fixture,
                terms: input
            }).validate()
        )
    );


    await check("partial payment uses net", async () => {

        const doc = new Invoice({
            ...fixture,
            terms,
            amountPaidPaise: 125000
        });

        await doc.validate();

        assert.equal(
            invoiceFinancials(doc).balancePaise,
            125000
        );

        assert.equal(
            invoiceFinancials(doc).status,
            "partially_paid"
        );
    });


    await check("fully paid net", async () => {

        const doc = new Invoice({
            ...fixture,
            terms,
            amountPaidPaise: 250000
        });

        await doc.validate();

        assert.equal(
            invoiceFinancials(doc).balancePaise,
            0
        );

        assert.equal(
            invoiceFinancials(doc).status,
            "paid"
        );
    });


    await check("net overpayment rejected", async () => {

        const doc = new Invoice({
            ...fixture,
            terms,
            amountPaidPaise: 250001
        });

        await assert.rejects(doc.validate());

        assert.throws(() =>
            invoiceFinancials(doc)
        );
    });


    await check("corrupt stored terms fail closed", () =>

        assert.throws(() =>

            invoiceFinancials({
                ...fixture,

                terms: {
                    ...terms,
                    installments: [],
                    discountAmountPaise: 275000
                }
            })
        )
    );


    await check("issue payload still rejects terms", () =>

        assert.equal(

            createInvoiceSchema.safeParse({

                feeStructureId: String(id()),
                studentMembershipId: String(id()),
                billingPeriod: "2026-12",
                dueDate: "2026-12-31",
                terms: input

            }).success,

            false
        )
    );


    await check("existing unique index unchanged", () =>

        assert(

            Invoice.schema.indexes().some(

                ([keys, opts]) =>

                    opts.unique === true &&

                    Object.keys(keys).join(",") ===
                    "organizationId,feeStructureId,studentMembershipId,billingKey"

            )
        )
    );


    console.log(`${passed} invoice terms tests passed.`);


})().catch(e => {

    console.error(e);

    process.exitCode = 1;

});
