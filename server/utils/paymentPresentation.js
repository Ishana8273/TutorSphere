
const {
    validDate,
    invoiceFinancials
} = require("./invoiceTerms");


const timeZone = "Asia/Kolkata";

const dateFormatter = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
});


// Get current Indian calendar date

function indiaDate(now = new Date()) {

    const parts = Object.fromEntries(

        dateFormatter.formatToParts(now)
            .map(p => [p.type, p.value])

    );

    return `${parts.year}-${parts.month}-${parts.day}`;
}


// Calculate installment-wise payment allocation

function buildPaymentSchedule(invoice, asOfDate = indiaDate()) {

    if (!validDate(asOfDate)) {

        throw new Error("Invalid as-of date.");

    }

    const financials = invoiceFinancials(invoice);

    const plan = invoice.terms?.installments ?? [];


    // Use a single due item when no installment plan exists

    const rows = plan.length ? plan : [{

        dueDate: invoice.dueDate,

        amountPaise: financials.payableAmountPaise

    }];


    let remainingPaid = invoice.amountPaidPaise;


    const installments = rows.map((row, index) => {

        const paid = Math.min(
            remainingPaid,
            row.amountPaise
        );

        remainingPaid -= paid;

        const balance = row.amountPaise - paid;

        return {

            number: index + 1,

            dueDate: row.dueDate,

            amountPaise: row.amountPaise,

            paidAmountPaise: paid,

            balancePaise: balance,

            status: balance === 0
                ? "paid"
                : paid === 0
                    ? "unpaid"
                    : "partially_paid",

            overdue: balance > 0 &&
                row.dueDate < asOfDate

        };

    });


    const sum = items => items.reduce(

        (total, row) => total + row.balancePaise,

        0

    );


    // Verify allocation integrity

    if (

        remainingPaid !== 0 ||

        sum(installments) !== financials.balancePaise

    ) {

        throw new Error(
            "Invalid installment allocation."
        );

    }


    return {

        invoiceId: invoice._id,

        currency: invoice.currency,

        asOfDate,

        timeZone,

        hasInstallmentPlan: plan.length > 0,

        totalAmountPaise: invoice.totalAmountPaise,

        amountPaidPaise: invoice.amountPaidPaise,

        ...financials,

        overdueAmountPaise: sum(

            installments.filter(row => row.overdue)

        ),

        dueTodayAmountPaise: sum(

            installments.filter(
                row => row.dueDate === asOfDate
            )

        ),

        nextOutstandingDueDate: installments.find(

            row => row.balancePaise > 0

        )?.dueDate ?? null,

        installments

    };

}


// Generate stable payment receipt

function buildReceipt(invoice, payment) {

    const same = (a, b) =>
        String(a) === String(b);

    const id = v =>
        /^[a-fA-F0-9]{24}$/.test(String(v));


    // Validate payment and invoice relationship

    if (

        !id(payment._id) ||

        !same(payment.invoiceId, invoice._id) ||

        !same(
            payment.organizationId,
            invoice.organizationId
        ) ||

        !same(payment.batchId, invoice.batchId) ||

        !same(
            payment.studentMembershipId,
            invoice.studentMembershipId
        ) ||

        payment.currency !== "INR" ||

        payment.currency !== invoice.currency ||

        !Number.isSafeInteger(payment.amountPaise) ||

        payment.amountPaise < 1 ||

        payment.amountPaise > invoice.amountPaidPaise ||

        !(payment.recordedAt instanceof Date) ||

        !Number.isFinite(payment.recordedAt.getTime()) ||

        !["cash", "upi", "bank_transfer"].includes(
            payment.method
        ) ||

        (
            payment.method === "cash"

                ? payment.reference != null

                : typeof payment.reference !== "string" ||
                    !/^[A-Z0-9][A-Z0-9._/-]{2,79}$/.test(
                        payment.reference
                    )
        )

    ) {

        throw new Error(
            "Invalid payment receipt data."
        );

    }


    return {

        receiptNumber:
            `TS-${String(payment._id).toUpperCase()}`,

        paymentId: payment._id,

        invoiceId: invoice._id,

        organizationId: invoice.organizationId,

        batchId: invoice.batchId,

        studentMembershipId: invoice.studentMembershipId,

        feeName: invoice.feeName,

        feeCode: invoice.feeCode,

        billingPeriod: invoice.frequency === "monthly"
            ? invoice.billingKey
            : null,

        currency: payment.currency,

        amountPaise: payment.amountPaise,

        method: payment.method,

        reference: payment.reference ?? null,

        recordedAt: payment.recordedAt

    };

}


module.exports = {

    indiaDate,

    buildPaymentSchedule,

    buildReceipt

};
