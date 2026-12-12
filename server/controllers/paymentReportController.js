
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

    buildPaymentSchedule,

    buildReceipt,

    indiaDate

} = require("../utils/paymentPresentation");


// Common helpers

const reject = (status, message) => ({
    status,
    message
});


const fail = (res, status, message) =>
    res.status(status).json({
        success: false,
        message
    });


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


// Verify payment ledger integrity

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


// Shared schedule and receipt retrieval controller

async function readReport(req, res, receipt) {

    res.set("Cache-Control", "no-store");


    const {

        batchId,

        invoiceId,

        paymentId

    } = req.params;


    // Validate resource IDs

    const ids = receipt

        ? [batchId, invoiceId, paymentId]

        : [batchId, invoiceId];


    if (!ids.every(id => mongoose.isObjectIdOrHexString(id))) {

        return fail(

            res,

            400,

            "Invalid batch, invoice or payment ID."

        );

    }


    try {

        const asOfDate = indiaDate();


        const result =
            await mongoose.connection.transaction(

                async session => {


                    // Verify administrator

                    if (!await activeAdmin(req, session)) {

                        return reject(

                            403,

                            "Payment report access denied."

                        );

                    }


                    const organizationId =
                        req.tenant.organizationId;


                    // Verify batch

                    if (!await Batch.exists({

                        _id: batchId,

                        organizationId

                    }).session(session)) {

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

                    })
                        .session(session)
                        .lean();


                    if (!invoice) {

                        return reject(

                            404,

                            "Invoice not found."

                        );

                    }


                    // Verify financial integrity

                    invoiceFinancials(invoice);

                    await verifyLedger(invoice, session);


                    // Retrieve installment schedule

                    if (!receipt) {

                        return {

                            status: 200,

                            data: {

                                schedule: buildPaymentSchedule(

                                    invoice,

                                    asOfDate

                                )

                            }

                        };

                    }


                    // Retrieve scoped payment

                    const payment = await Payment.findOne({

                        _id: paymentId,

                        organizationId,

                        batchId,

                        invoiceId: invoice._id,

                        studentMembershipId:
                            invoice.studentMembershipId

                    })
                        .session(session)
                        .lean();


                    if (!payment) {

                        return reject(

                            404,

                            "Payment not found."

                        );

                    }


                    // Generate receipt

                    return {

                        status: 200,

                        data: {

                            receipt: buildReceipt(

                                invoice,

                                payment

                            )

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


        return res.status(200).json({

            success: true,

            data: result.data

        });


    } catch (error) {

        console.error(

            "Payment report error:",

            error.name,

            error.code || ""

        );


        return fail(

            res,

            500,

            "Unable to retrieve payment report."

        );

    }

}


// Export controller functions

module.exports = {

    getPaymentSchedule: (req, res) =>

        readReport(req, res, false),

    getPaymentReceipt: (req, res) =>

        readReport(req, res, true)

};
