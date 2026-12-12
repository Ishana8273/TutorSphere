
const mongoose = require("mongoose");

const Payment = require("../models/Payment");
const Invoice = require("../models/Invoice");
const Batch = require("../models/Batch");
const Membership = require("../models/Membership");
const User = require("../models/User");

const {
    invoiceFinancials
} = require("../utils/invoiceTerms");

const {
    recordPaymentSchema
} = require("../validators/paymentValidator");


// Common helper functions

const reject = (status, message) => ({
    status,
    message
});


const fail = (res, status, message) =>
    res.status(status).json({
        success: false,
        message
    });


const validId = id =>
    mongoose.isObjectIdOrHexString(id);


const sameId = (a, b) =>
    String(a) === String(b);


// Verify active administrator

async function activeAdmin(req, session) {

    const member = await Membership.exists({

        _id: req.tenant.membership._id,

        organizationId: req.tenant.organizationId,

        userId: req.user._id,

        status: "active",

        roles: "admin"

    }).session(session);


    return Boolean(

        member && await User.exists({

            _id: req.user._id,

            accountStatus: "active"

        }).session(session)

    );
}


// Calculate current invoice financial summary

function summary(invoice) {

    return {

        _id: invoice._id,

        totalAmountPaise: invoice.totalAmountPaise,

        amountPaidPaise: invoice.amountPaidPaise,

        ...invoiceFinancials(invoice)

    };
}


// Verify whether a repeated request has identical details

function matchesRequest(payment, invoice, input) {

    return (

        sameId(payment.invoiceId, invoice._id) &&

        sameId(payment.batchId, invoice.batchId) &&

        sameId(
            payment.studentMembershipId,
            invoice.studentMembershipId
        ) &&

        payment.currency === invoice.currency &&

        payment.amountPaise === input.amountPaise &&

        payment.method === input.method &&

        (payment.reference ?? null) ===
            (input.reference ?? null)

    );
}


// Verify payment ledger against invoice balance

async function verifyLedger(invoice, session) {

    const groups = await Payment.aggregate([

        {
            $match: {

                organizationId: invoice.organizationId,

                invoiceId: invoice._id

            }
        },

        {
            $group: {

                _id: {

                    batchId: "$batchId",

                    studentMembershipId:
                        "$studentMembershipId",

                    currency: "$currency"

                },

                total: {
                    $sum: "$amountPaise"
                }

            }
        }

    ]).session(session);


    const group = groups[0];


    if (

        groups.length > 1 ||

        (
            group &&

            (
                !sameId(
                    group._id.batchId,
                    invoice.batchId
                ) ||

                !sameId(
                    group._id.studentMembershipId,
                    invoice.studentMembershipId
                ) ||

                group._id.currency !== invoice.currency
            )
        ) ||

        (group?.total ?? 0) !== invoice.amountPaidPaise

    ) {

        throw new Error(
            "Payment ledger does not match invoice balance."
        );

    }
}


// Shared payment recording and retrieval controller

async function handle(req, res, write) {

    res.set("Cache-Control", "no-store");


    const {

        batchId,

        invoiceId

    } = req.params;


    const {

        page = "1"

    } = req.query;


    // Validate resource IDs

    if (![batchId, invoiceId].every(validId)) {

        return fail(
            res,
            400,
            "Invalid batch or invoice ID."
        );

    }


    // Validate payment history pagination

    if (

        !write &&

        (
            typeof page !== "string" ||

            !/^[1-9]\d{0,3}$/.test(page)
        )

    ) {

        return fail(
            res,
            400,
            "Invalid page."
        );

    }


    // Validate payment payload

    const parsed = write

        ? recordPaymentSchema.safeParse(req.body)

        : null;


    if (write && !parsed.success) {

        return fail(
            res,
            400,
            "Invalid payment payload."
        );

    }


    try {

        const result =
            await mongoose.connection.transaction(

                async session => {


                    // Verify administrator authorization

                    if (!await activeAdmin(req, session)) {

                        return reject(
                            403,
                            "Payment access denied."
                        );

                    }


                    const organizationId =
                        req.tenant.organizationId;


                    const batchScope = {

                        _id: batchId,

                        organizationId

                    };


                    // Verify batch belongs to organization

                    const batch = await Batch.findOne(
                        batchScope
                    )
                        .session(session)
                        .lean();


                    if (!batch) {

                        return reject(
                            404,
                            "Batch not found."
                        );

                    }


                    // Retrieve scoped invoice

                    const invoice = await Invoice.findOne({

                        _id: invoiceId,

                        organizationId,

                        batchId

                    }).session(session);


                    if (!invoice) {

                        return reject(
                            404,
                            "Invoice not found."
                        );

                    }


                    // Validate existing financial state

                    const financials = summary(invoice);


                    await verifyLedger(invoice, session);


                    // Retrieve payment history

                    if (!write) {

                        const rows = await Payment.find({

                            organizationId,

                            batchId,

                            invoiceId: invoice._id

                        })

                            .sort({
                                recordedAt: -1,
                                _id: -1
                            })

                            .skip(
                                (Number(page) - 1) * 50
                            )

                            .limit(51)

                            .session(session)

                            .lean();


                        return {

                            status: 200,

                            data: {

                                invoice: financials,

                                payments: rows.slice(0, 50),

                                page: Number(page),

                                hasMore: rows.length > 50

                            }

                        };

                    }


                    const input = parsed.data;


                    // Check idempotency key

                    const existing = await Payment.findOne({

                        organizationId,

                        requestId: input.requestId

                    })
                        .session(session)
                        .lean();


                    if (existing) {

                        if (!matchesRequest(
                            existing,
                            invoice,
                            input
                        )) {

                            return reject(
                                409,
                                "Payment request ID already used for different details."
                            );

                        }


                        // Return existing payment without
                        // recording it again

                        return {

                            status: 200,

                            data: {

                                payment: existing,

                                invoice: financials,

                                replayed: true

                            }

                        };

                    }


                    // Prevent duplicate external references

                    if (

                        input.reference !== undefined &&

                        await Payment.exists({

                            organizationId,

                            reference: input.reference

                        }).session(session)

                    ) {

                        return reject(
                            409,
                            "Payment reference already recorded."
                        );

                    }


                    // Prevent overpayment

                    if (
                        input.amountPaise >
                        financials.balancePaise
                    ) {

                        return reject(
                            409,
                            "Payment exceeds outstanding invoice balance."
                        );

                    }


                    // Shared financial transaction lock

                    const lock = await Batch.updateOne(

                        {

                            ...batchScope,

                            status: batch.status

                        },

                        {

                            $inc: {
                                feeRevision: 1
                            }

                        },

                        {

                            session,

                            timestamps: false

                        }

                    );


                    if (lock.matchedCount !== 1) {

                        return reject(
                            409,
                            "Batch unavailable."
                        );

                    }


                    // Create immutable payment record

                    const payment = new Payment({

                        organizationId,

                        batchId: invoice.batchId,

                        invoiceId: invoice._id,

                        studentMembershipId:
                            invoice.studentMembershipId,

                        currency: invoice.currency,

                        ...input,

                        recordedBy: req.user._id,

                        recordedAt: new Date()

                    });


                    await payment.save({ session });


                    // Update invoice paid amount
                    // inside the same transaction

                    invoice.amountPaidPaise +=
                        input.amountPaise;


                    await invoice.save({ session });


                    return {

                        status: 201,

                        data: {

                            payment: payment.toObject(),

                            invoice: summary(invoice),

                            replayed: false

                        }

                    };

                },

                {

                    readConcern: {
                        level: "snapshot"
                    }

                }

            );


        if (!result.data) {

            return fail(

                res,

                result.status,

                result.message

            );

        }


        return res.status(result.status).json({

            success: true,

            data: result.data

        });


    } catch (error) {

        if (error.code === 11000) {

            return fail(

                res,

                409,

                "Payment request ID or reference already recorded."

            );

        }


        console.error(

            "Payment error:",

            error.name,

            error.code || ""

        );


        return fail(

            res,

            500,

            "Unable to process payment request."

        );

    }
}


// Export controller functions

module.exports = {

    recordPayment: (req, res) =>
        handle(req, res, true),

    getPayments: (req, res) =>
        handle(req, res, false)

};
