
const {
    emptySummary,
    addToSummary,
    invoiceView
} = require("./studentFinance");


const methods = [
    "cash",
    "upi",
    "bank_transfer"
];


const safeAdd = (a, b) => {

    const sum = a + b;

    if (
        !Number.isSafeInteger(a) ||
        a < 0 ||
        !Number.isSafeInteger(b) ||
        b < 0 ||
        !Number.isSafeInteger(sum)
    ) {

        throw new Error("Invalid financial total.");

    }

    return sum;
};


// Initialize financial totals

function createTotals() {

    return {

        summary: emptySummary(),

        paymentCount: 0,

        paymentMethods: methods.map(method => ({

            method,

            paymentCount: 0,

            amountPaise: 0

        }))

    };

}


// Accumulate invoice and payment information

function accumulate(totals, invoice, groups, asOfDate) {

    const view = invoiceView(invoice, asOfDate);

    const same = (a, b) =>
        String(a) === String(b);

    const seen = new Set();

    let total = 0;


    // Validate payment ledger groups

    for (const g of groups) {

        const k = g._id;

        if (

            !same(k.invoiceId, invoice._id) ||

            !same(k.batchId, invoice.batchId) ||

            !same(
                k.studentMembershipId,
                invoice.studentMembershipId
            ) ||

            k.currency !== invoice.currency ||

            !methods.includes(k.method) ||

            seen.has(k.method) ||

            g.invalid !== 0 ||

            !Number.isSafeInteger(g.count) ||

            g.count < 1 ||

            !Number.isSafeInteger(g.total) ||

            g.total < g.count

        ) {

            throw new Error(
                "Invalid payment ledger group."
            );

        }

        seen.add(k.method);

        total = safeAdd(total, g.total);

    }


    // Verify invoice and payment ledger consistency

    if (total !== invoice.amountPaidPaise) {

        throw new Error(
            "Payment ledger mismatch."
        );

    }


    addToSummary(totals.summary, view);


    // Accumulate payment methods

    for (const g of groups) {

        const method = totals.paymentMethods.find(

            m => m.method === g._id.method

        );

        method.paymentCount = safeAdd(

            method.paymentCount,

            g.count

        );

        method.amountPaise = safeAdd(

            method.amountPaise,

            g.total

        );

        totals.paymentCount = safeAdd(

            totals.paymentCount,

            g.count

        );

    }

}


// Calculate final financial totals

function finishTotals(totals) {

    const {

        summary,

        paymentMethods,

        paymentCount

    } = totals;


    const collected = paymentMethods.reduce(

        (sum, m) => safeAdd(sum, m.amountPaise),

        0

    );


    if (

        collected !== summary.amountPaidPaise ||

        paymentMethods.reduce(

            (sum, m) => safeAdd(sum, m.paymentCount),

            0

        ) !== paymentCount

    ) {

        throw new Error(
            "Financial totals mismatch."
        );

    }


    return {

        summary: {

            ...summary,

            paymentCount,

            collectionRatePercentage:

                summary.payableAmountPaise === 0

                    ? null

                    : Math.round(

                        (collected / summary.payableAmountPaise) * 10000

                    ) / 100

        },

        paymentMethods

    };

}


module.exports = {

    createTotals,

    accumulate,

    finishTotals

};
