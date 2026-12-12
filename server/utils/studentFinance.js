
const {
    buildPaymentSchedule,
    buildReceipt
} = require("./paymentPresentation");


const moneyFields = [
    "totalAmountPaise",
    "discountAmountPaise",
    "payableAmountPaise",
    "amountPaidPaise",
    "balancePaise",
    "overdueAmountPaise",
    "dueTodayAmountPaise"
];


// Initialize financial summary

function emptySummary() {

    return {

        invoiceCount: 0,

        paidInvoiceCount: 0,

        unpaidInvoiceCount: 0,

        partiallyPaidInvoiceCount: 0,

        ...Object.fromEntries(
            moneyFields.map(k => [k, 0])
        ),

        nextOutstandingDueDate: null

    };

}


// Accumulate invoice financial information

function addToSummary(summary, row) {

    summary.invoiceCount++;

    const counts = {

        paid: "paidInvoiceCount",

        unpaid: "unpaidInvoiceCount",

        partially_paid: "partiallyPaidInvoiceCount"

    };

    if (!counts[row.status]) {
        throw new Error("Invalid invoice status.");
    }

    summary[counts[row.status]]++;


    for (const key of moneyFields) {

        const value = summary[key] + row[key];

        if (!Number.isSafeInteger(value) || value < 0) {

            throw new Error("Invalid financial total.");

        }

        summary[key] = value;

    }


    const next = row.nextOutstandingDueDate;

    if (
        next &&
        (
            !summary.nextOutstandingDueDate ||
            next < summary.nextOutstandingDueDate
        )
    ) {

        summary.nextOutstandingDueDate = next;

    }

}


// Construct privacy-safe invoice response

function invoiceView(invoice, asOfDate, detail = false) {

    if (invoice.currency !== "INR") {

        throw new Error("Invalid invoice currency.");

    }

    const {
        installments,
        ...schedule
    } = buildPaymentSchedule(invoice, asOfDate);


    const view = {

        ...schedule,

        batchId: invoice.batchId,

        feeName: invoice.feeName,

        feeCode: invoice.feeCode,

        frequency: invoice.frequency,

        billingPeriod: invoice.frequency === "monthly"
            ? invoice.billingKey
            : null,

        issuedAt: invoice.issuedAt,

        dueDate: invoice.dueDate

    };


    if (detail) {

        view.installments = installments;

        view.components = invoice.components.map(c => ({

            name: c.name,

            amountPaise: c.amountPaise

        }));

    }

    return view;

}


// Construct privacy-safe receipt

function receiptView(invoice, payment) {

    // Keep external transaction references private.

    const {
        reference,
        ...receipt
    } = buildReceipt(invoice, payment);

    return receipt;

}


// Verify invoice and payment ledger consistency

function assertLedger(invoice, groups) {

    const same = (a, b) =>
        String(a) === String(b);

    const group = groups[0];

    if (

        groups.length > 1 ||

        (
            group &&

            (

                !same(
                    group._id.invoiceId,
                    invoice._id
                ) ||

                !same(
                    group._id.batchId,
                    invoice.batchId
                ) ||

                !same(
                    group._id.studentMembershipId,
                    invoice.studentMembershipId
                ) ||

                group._id.currency !== invoice.currency ||

                group.invalid !== 0

            )
        ) ||

        (group?.total ?? 0) !== invoice.amountPaidPaise

    ) {

        throw new Error(
            "Payment ledger does not match invoice."
        );

    }

}


module.exports = {

    emptySummary,

    addToSummary,

    invoiceView,

    receiptView,

    assertLedger

};
