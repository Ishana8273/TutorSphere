
const mongoose = require("mongoose");

const Invoice = require("../models/Invoice");
const Payment = require("../models/Payment");
const Membership = require("../models/Membership");
const User = require("../models/User");
const ParentStudentLink = require("../models/ParentStudentLink");

const {
    indiaDate
} = require("../utils/paymentPresentation");

const {
    emptySummary,
    addToSummary,
    invoiceView,
    receiptView,
    assertLedger
} = require("../utils/studentFinance");


// Common helpers

const fail = (res, status, message) =>
    res.status(status).json({
        success: false,
        message
    });

const reject = (status, message) => ({
    status,
    message
});

const validId = id =>
    mongoose.isObjectIdOrHexString(id);

const order = {
    issuedAt: -1,
    _id: -1
};

const pageSize = 50;


// Verify active membership and user account

async function eligibleMember(filter, role, session) {

    const member = await Membership.findOne({

        ...filter,

        status: "active",

        roles: role

    })
        .select("userId organizationId")
        .session(session)
        .lean();

    if (!member) return null;


    const user = await User.exists({

        _id: member.userId,

        accountStatus: "active",

        roles: role

    }).session(session);


    return user ? member : null;

}


// Reconcile a bounded group of invoices
// against their payment ledger records

async function verifyLedgers(
    invoices,
    organizationId,
    session
) {

    if (!invoices.length) return;


    const groups = await Payment.aggregate([

        {
            $match: {

                organizationId,

                invoiceId: {
                    $in: invoices.map(i => i._id)
                }

            }
        },

        {
            $group: {

                _id: {

                    invoiceId: "$invoiceId",

                    batchId: "$batchId",

                    studentMembershipId:
                        "$studentMembershipId",

                    currency: "$currency"

                },

                total: {
                    $sum: "$amountPaise"
                },

                invalid: {

                    $sum: {

                        $cond: [

                            {
                                $cond: [

                                    {
                                        $isNumber: "$amountPaise"
                                    },

                                    {
                                        $and: [

                                            {
                                                $gte: [
                                                    "$amountPaise",
                                                    1
                                                ]
                                            },

                                            {
                                                $lte: [
                                                    "$amountPaise",
                                                    100000000
                                                ]
                                            },

                                            {
                                                $eq: [

                                                    "$amountPaise",

                                                    {
                                                        $trunc:
                                                            "$amountPaise"
                                                    }

                                                ]
                                            }

                                        ]
                                    },

                                    false

                                ]
                            },

                            0,

                            1

                        ]

                    }

                }

            }

        }

    ]).session(session);


    const byInvoice = new Map();


    for (const group of groups) {

        const key = String(group._id.invoiceId);

        if (!byInvoice.has(key)) {

            byInvoice.set(key, []);

        }

        byInvoice.get(key).push(group);

    }


    for (const invoice of invoices) {

        assertLedger(

            invoice,

            byInvoice.get(
                String(invoice._id)
            ) ?? []

        );

    }

}


// Build complete financial dashboard
// Summary totals cover all invoices, not just one page.

async function dashboard(
    scope,
    page,
    asOfDate,
    session
) {

    const summary = emptySummary();

    const invoices = [];

    let last = null;

    const start = (page - 1) * pageSize;


    for (;;) {

        // Keyset pagination for internal database reads

        const filter = last ? {

            ...scope,

            $or: [

                {
                    issuedAt: {
                        $lt: last.issuedAt
                    }
                },

                {
                    issuedAt: last.issuedAt,

                    _id: {
                        $lt: last._id
                    }
                }

            ]

        } : scope;


        const rows = await Invoice.find(filter)

            .sort(order)

            .limit(100)

            .session(session)

            .lean();


        if (!rows.length) break;


        await verifyLedgers(
            rows,
            scope.organizationId,
            session
        );


        for (const row of rows) {

            const view = invoiceView(
                row,
                asOfDate
            );

            const index = summary.invoiceCount;

            addToSummary(summary, view);

            if (

                index >= start &&

                index < start + pageSize

            ) {

                invoices.push(view);

            }

        }


        if (rows.length < 100) break;


        last = rows[rows.length - 1];

    }


    return {

        studentMembershipId:
            scope.studentMembershipId,

        currency: "INR",

        asOfDate,

        timeZone: "Asia/Kolkata",

        summary,

        invoices,

        page,

        hasMore:
            summary.invoiceCount > start + pageSize

    };

}


// Shared financial controller for students and parents

async function readFinance(req, res, forParent, mode) {

    res.set("Cache-Control", "no-store");


    const {
        invoiceId,
        paymentId
    } = req.params;


    const {
        page = "1"
    } = req.query;


    // Students cannot supply another student's membership ID.

    const studentId = forParent

        ? req.params.studentMembershipId

        : req.tenant.membership._id;


    // Validate resource IDs

    if (

        !validId(studentId) ||

        (
            mode !== "dashboard" &&
            !validId(invoiceId)
        ) ||

        (
            mode === "receipt" &&
            !validId(paymentId)
        )

    ) {

        return fail(

            res,

            400,

            "Invalid student, invoice or payment ID."

        );

    }


    // Validate pagination

    if (

        mode !== "receipt" &&

        (
            typeof page !== "string" ||

            !/^[1-9]\d{0,3}$/.test(page)
        )

    ) {

        return fail(res, 400, "Invalid page.");

    }


    try {

        const result =
            await mongoose.connection.transaction(

                async session => {


                    const {
                        organizationId,
                        membership
                    } = req.tenant;


                    // Verify requester

                    const actor = await eligibleMember({

                        _id: membership._id,

                        organizationId,

                        userId: req.user._id

                    },

                        forParent ? "parent" : "student",

                        session

                    );


                    if (!actor) {

                        return reject(

                            403,

                            "Financial access denied."

                        );

                    }


                    let student = actor;


                    // Verify parent-child relationship

                    if (forParent) {

                        const link =
                            await ParentStudentLink.exists({

                                organizationId,

                                parentMembershipId:
                                    actor._id,

                                studentMembershipId:
                                    studentId,

                                status: "active"

                            }).session(session);


                        if (!link) {

                            return reject(

                                404,

                                "Linked student not found."

                            );

                        }


                        student = await eligibleMember({

                            _id: studentId,

                            organizationId

                        },

                            "student",

                            session

                        );


                        if (!student) {

                            return reject(

                                404,

                                "Linked student not found."

                            );

                        }

                    }


                    // Establish secure student and tenant scope

                    const scope = {

                        organizationId:
                            actor.organizationId,

                        studentMembershipId:
                            student._id

                    };


                    const asOfDate = indiaDate();


                    // Retrieve complete financial dashboard

                    if (mode === "dashboard") {

                        return {

                            status: 200,

                            data: {

                                dashboard: await dashboard(

                                    scope,

                                    Number(page),

                                    asOfDate,

                                    session

                                )

                            }

                        };

                    }


                    // Historical invoices remain visible
                    // after withdrawal or batch/template archival.

                    const invoice = await Invoice.findOne({

                        ...scope,

                        _id: invoiceId

                    })
                        .session(session)
                        .lean();


                    if (!invoice) {

                        return reject(

                            404,

                            "Invoice not found."

                        );

                    }


                    const view = invoiceView(

                        invoice,

                        asOfDate,

                        true

                    );


                    await verifyLedgers(

                        [invoice],

                        scope.organizationId,

                        session

                    );


                    const paymentScope = {

                        ...scope,

                        batchId: invoice.batchId,

                        invoiceId: invoice._id

                    };


                    // Retrieve individual payment receipt

                    if (mode === "receipt") {

                        const payment =
                            await Payment.findOne({

                                ...paymentScope,

                                _id: paymentId

                            })
                                .session(session)
                                .lean();


                        if (!payment) {

                            return reject(

                                404,

                                "Payment not found."

                            );

                        }


                        return {

                            status: 200,

                            data: {

                                receipt: receiptView(

                                    invoice,

                                    payment

                                )

                            }

                        };

                    }


                    // Retrieve invoice payment history

                    const rows = await Payment.find(

                        paymentScope

                    )

                        .sort({

                            recordedAt: -1,

                            _id: -1

                        })

                        .skip(
                            (Number(page) - 1) * pageSize
                        )

                        .limit(pageSize + 1)

                        .session(session)

                        .lean();


                    return {

                        status: 200,

                        data: {

                            invoice: view,

                            payments: rows

                                .slice(0, pageSize)

                                .map(p =>
                                    receiptView(invoice, p)
                                ),

                            page: Number(page),

                            hasMore:
                                rows.length > pageSize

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

            "Student finance error:",

            error.name,

            error.code || ""

        );


        return fail(

            res,

            500,

            "Unable to retrieve financial records."

        );

    }

}


// Export student and parent controllers

module.exports = {

    getMyFinances: (req, res) =>

        readFinance(req, res, false, "dashboard"),


    getMyInvoice: (req, res) =>

        readFinance(req, res, false, "invoice"),


    getMyReceipt: (req, res) =>

        readFinance(req, res, false, "receipt"),


    getChildFinances: (req, res) =>

        readFinance(req, res, true, "dashboard"),


    getChildInvoice: (req, res) =>

        readFinance(req, res, true, "invoice"),


    getChildReceipt: (req, res) =>

        readFinance(req, res, true, "receipt")

};
