
const mongoose = require("mongoose");

const Invoice = require("../models/Invoice");
const Payment = require("../models/Payment");
const Batch = require("../models/Batch");
const Membership = require("../models/Membership");
const User = require("../models/User");

const {
    indiaDate
} = require("../utils/paymentPresentation");

const {

    createTotals,

    accumulate,

    finishTotals

} = require("../utils/adminFinance");


// Common helpers

const fail = (res, status, message) =>
    res.status(status).json({

        success: false,

        message

    });


const order = {

    batchId: 1,

    issuedAt: -1,

    _id: -1

};


const pageSize = 50;


// Verify active administrator

async function activeAdmin(req, session) {

    const m = await Membership.exists({

        _id: req.tenant.membership._id,

        organizationId: req.tenant.organizationId,

        userId: req.user._id,

        status: "active",

        roles: "admin"

    }).session(session);


    return Boolean(

        m && await User.exists({

            _id: req.user._id,

            accountStatus: "active"

        }).session(session)

    );

}


// Group payment records by invoice and method

async function paymentGroups(
    organizationId,
    invoices,
    session
) {

    const rows = await Payment.aggregate([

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

                    currency: "$currency",

                    method: "$method"

                },


                total: {

                    $sum: "$amountPaise"

                },


                count: {

                    $sum: 1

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


    const grouped = new Map();


    for (const row of rows) {

        const key = String(row._id.invoiceId);

        if (!grouped.has(key)) {

            grouped.set(key, []);

        }

        grouped.get(key).push(row);

    }


    return grouped;

}


// Build organization or batch financial analytics

async function buildAnalytics(
    scope,
    page,
    asOfDate,
    session
) {

    const overall = createTotals();

    const batches = [];

    let batchCount = 0;

    let current = null;

    let last = null;

    const start = (page - 1) * pageSize;


    // Finalize individual batch summary

    function finishBatch() {

        if (!current) return;

        if (

            batchCount >= start &&

            batchCount < start + pageSize

        ) {

            batches.push({

                batchId: current.id,

                ...finishTotals(current.totals)

            });

        }

        batchCount++;

    }


    // Scan invoice history in bounded chunks.
    // Reuses the existing invoice listing index.

    for (;;) {

        const filter = last ? {

            ...scope,

            $or: [

                {

                    batchId: {

                        $gt: last.batchId

                    }

                },

                {

                    batchId: last.batchId,

                    issuedAt: {

                        $lt: last.issuedAt

                    }

                },

                {

                    batchId: last.batchId,

                    issuedAt: last.issuedAt,

                    _id: {

                        $lt: last._id

                    }

                }

            ]

        } : scope;


        const invoices = await Invoice.find(filter)

            .sort(order)

            .limit(100)

            .session(session)

            .lean();


        if (!invoices.length) break;


        const groups = await paymentGroups(

            scope.organizationId,

            invoices,

            session

        );


        for (const invoice of invoices) {

            // Start a new batch summary

            if (

                !current ||

                String(current.id) !== String(invoice.batchId)

            ) {

                finishBatch();

                current = {

                    id: invoice.batchId,

                    totals: createTotals()

                };

            }


            const ledger = groups.get(

                String(invoice._id)

            ) ?? [];


            // Update complete organization totals

            accumulate(

                overall,

                invoice,

                ledger,

                asOfDate

            );


            // Update individual batch totals

            accumulate(

                current.totals,

                invoice,

                ledger,

                asOfDate

            );

        }


        if (invoices.length < 100) break;


        last = invoices[invoices.length - 1];

    }


    finishBatch();


    // Detect unmatched or orphan payment records

    const count = await Payment.countDocuments(scope)

        .session(session);


    if (count !== overall.paymentCount) {

        throw new Error(
            "Unmatched payment records."
        );

    }


    // Retrieve batch names, codes and statuses

    const labels = await Batch.find({

        organizationId: scope.organizationId,

        _id: {

            $in: batches.map(b => b.batchId)

        }

    })

        .select("name code status")

        .session(session)

        .lean();


    const byId = new Map(

        labels.map(b => [

            String(b._id),

            b

        ])

    );


    for (const b of batches) {

        const label = byId.get(

            String(b.batchId)

        );


        if (!label) {

            throw new Error(
                "Missing invoice batch."
            );

        }


        b.batchName = label.name;

        b.batchCode = label.code;

        b.batchStatus = label.status;

    }


    return {

        currency: "INR",

        asOfDate,

        timeZone: "Asia/Kolkata",

        batchId: scope.batchId ?? null,

        ...finishTotals(overall),

        batchCount,

        batches,

        page,

        hasMore:

            batchCount > start + pageSize

    };

}


// Administrator financial analytics API

async function getFinanceAnalytics(req, res) {

    res.set("Cache-Control", "no-store");


    const {

        batchId,

        page = "1"

    } = req.query;


    // Strict query validation

    if (

        Object.keys(req.query).some(

            k => !["batchId", "page"].includes(k)

        ) ||

        typeof page !== "string" ||

        !/^[1-9]\d{0,3}$/.test(page) ||

        (

            batchId !== undefined &&

            (

                typeof batchId !== "string" ||

                !mongoose.isObjectIdOrHexString(batchId)

            )

        )

    ) {

        return fail(

            res,

            400,

            "Invalid financial analytics query."

        );

    }


    try {

        const result =
            await mongoose.connection.transaction(

                async session => {


                    // Verify administrator access

                    if (!await activeAdmin(req, session)) {

                        return {

                            status: 403,

                            message: "Financial access denied."

                        };

                    }


                    // Establish secure organization scope

                    const scope = {

                        organizationId:
                            new mongoose.Types.ObjectId(

                                String(req.tenant.organizationId)

                            )

                    };


                    // Apply optional batch filter

                    if (batchId !== undefined) {

                        scope.batchId =
                            new mongoose.Types.ObjectId(batchId);


                        if (!await Batch.exists({

                            _id: scope.batchId,

                            organizationId: scope.organizationId

                        }).session(session)) {

                            return {

                                status: 404,

                                message: "Batch not found."

                            };

                        }

                    }


                    // Generate financial analytics

                    const analytics = await buildAnalytics(

                        scope,

                        Number(page),

                        indiaDate(),

                        session

                    );


                    return {

                        status: 200,

                        analytics

                    };

                },

                {

                    readConcern: {

                        level: "snapshot"

                    }

                }

            );


        if (!result.analytics) {

            return fail(

                res,

                result.status,

                result.message

            );

        }


        return res.status(200).json({

            success: true,

            data: {

                analytics: result.analytics

            }

        });


    } catch (error) {

        console.error(

            "Finance analytics error:",

            error.name,

            error.code || ""

        );


        return fail(

            res,

            500,

            "Unable to retrieve financial analytics."

        );

    }

}


module.exports = {

    getFinanceAnalytics

};
