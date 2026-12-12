
const mongoose = require("mongoose");

const Invoice = require("../models/Invoice");
const FeeStructure = require("../models/FeeStructure");
const Batch = require("../models/Batch");
const Course = require("../models/Course");
const Enrollment = require("../models/Enrollment");
const Membership = require("../models/Membership");
const User = require("../models/User");

const {
    validTerms,
    invoiceFinancials
} = require("../utils/invoiceTerms");

const {
    createInvoiceSchema,
    configureInvoiceTermsSchema
} = require("../validators/invoiceValidator");


// Common helper functions

const validId = id =>
    mongoose.isObjectIdOrHexString(id);


const reject = (status, message) => ({
    status,
    message
});


const fail = (res, status, message) =>
    res.status(status).json({
        success: false,
        message
    });


const scope = req => ({

    organizationId: req.tenant.organizationId,

    batchId: req.params.batchId

});


const batchScope = req => ({

    organizationId: req.tenant.organizationId,

    _id: req.params.batchId

});


// Calculate and serialize invoice financial information

function serialize(row) {

    const data = typeof row.toObject === "function"
        ? row.toObject()
        : row;

    const {
        billingKey,
        terms,
        ...fields
    } = data;

    return {

        ...fields,

        billingPeriod: data.frequency === "monthly"
            ? billingKey
            : null,

        terms: terms ?? null,

        ...invoiceFinancials(data)

    };
}


// Verify active administrator

async function activeAdmin(req, session) {

    const member = await Membership.exists({

        _id: req.tenant.membership._id,

        organizationId: req.tenant.organizationId,

        userId: req.user._id,

        roles: "admin",

        status: "active"

    }).session(session);


    return Boolean(

        member && await User.exists({

            _id: req.user._id,

            accountStatus: "active"

        }).session(session)

    );
}


// Verify eligible student membership

async function eligibleStudent(req, id, session) {

    const member = await Membership.findOne({

        _id: id,

        organizationId: req.tenant.organizationId,

        roles: "student",

        status: "active"

    })
        .select("userId")
        .session(session)
        .lean();


    return Boolean(

        member && await User.exists({

            _id: member.userId,

            accountStatus: "active",

            roles: "student"

        }).session(session)

    );
}


// Handle database errors

function handleError(res, error) {

    if (error.code === 11000) {

        return fail(

            res,

            409,

            "Invoice already exists for this student, fee structure and billing period."

        );
    }


    console.error(

        "Invoice error:",

        error.name,

        error.code || ""

    );


    return fail(

        res,

        500,

        "Unable to process invoice request."

    );
}


// Issue individual student invoice

async function issueInvoice(req, res) {

    res.set("Cache-Control", "no-store");


    if (!validId(req.params.batchId)) {

        return fail(

            res,

            400,

            "Invalid batch ID."

        );
    }


    const parsed = createInvoiceSchema.safeParse(
        req.body
    );


    if (!parsed.success) {

        return fail(

            res,

            400,

            "Invalid invoice payload."

        );
    }


    const {

        feeStructureId,

        studentMembershipId,

        billingPeriod,

        dueDate

    } = parsed.data;


    try {

        const result =
            await mongoose.connection.transaction(

                async session => {


                    // Verify administrator access

                    if (!await activeAdmin(req, session)) {

                        return reject(

                            403,

                            "Invoice access denied."

                        );
                    }


                    // Verify batch

                    const batch = await Batch.findOne(

                        batchScope(req)

                    )
                        .session(session)
                        .lean();


                    if (!batch) {

                        return reject(

                            404,

                            "Batch not found."

                        );
                    }


                    if (batch.status !== "active") {

                        return reject(

                            409,

                            "An active batch is required."

                        );
                    }


                    // Verify parent course

                    if (!await Course.exists({

                        _id: batch.courseId,

                        organizationId: batch.organizationId,

                        status: "active"

                    }).session(session)) {

                        return reject(

                            409,

                            "Parent course is not active."

                        );
                    }


                    // Verify fee structure

                    const fee = await FeeStructure.findOne({

                        ...scope(req),

                        _id: feeStructureId

                    })
                        .session(session)
                        .lean();


                    if (!fee) {

                        return reject(

                            404,

                            "Fee structure not found."

                        );
                    }


                    if (fee.status !== "active") {

                        return reject(

                            409,

                            "An active fee structure is required."

                        );
                    }


                    // Validate billing frequency

                    if (

                        (
                            fee.frequency === "monthly" &&
                            !billingPeriod
                        ) ||

                        (
                            fee.frequency === "one_time" &&
                            billingPeriod !== undefined
                        )

                    ) {

                        return reject(

                            400,

                            "Monthly fees require a billing period; one-time fees must omit it."

                        );
                    }


                    // Verify eligible student

                    if (!await eligibleStudent(

                        req,

                        studentMembershipId,

                        session

                    )) {

                        return reject(

                            404,

                            "Eligible student not found."

                        );
                    }


                    // Verify active enrollment

                    if (!await Enrollment.exists({

                        ...scope(req),

                        studentMembershipId,

                        status: "active"

                    }).session(session)) {

                        return reject(

                            409,

                            "An active batch enrollment is required."

                        );
                    }


                    // Construct unique billing key

                    const billingKey =
                        fee.frequency === "monthly"
                            ? billingPeriod
                            : "once";


                    const key = {

                        organizationId: req.tenant.organizationId,

                        feeStructureId,

                        studentMembershipId,

                        billingKey

                    };


                    // Prevent duplicate invoices

                    if (await Invoice.exists(key).session(session)) {

                        return reject(

                            409,

                            "Invoice already exists for this student, fee structure and billing period."

                        );
                    }


                    // Coordinate with fee activation/archival,
                    // enrollment and batch changes.

                    const lock = await Batch.updateOne(

                        {

                            ...batchScope(req),

                            status: "active"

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


                    // Capture immutable price components

                    const components = fee.components.map(c => ({

                        name: c.name,

                        amountPaise: c.amountPaise

                    }));


                    // Create invoice

                    const doc = new Invoice({

                        ...scope(req),

                        ...key,

                        feeName: fee.name,

                        feeCode: fee.code,

                        frequency: fee.frequency,

                        currency: fee.currency,

                        dueDate,

                        components,

                        totalAmountPaise: components.reduce(

                            (sum, c) => sum + c.amountPaise,

                            0

                        ),

                        amountPaidPaise: 0,

                        issuedBy: req.user._id,

                        issuedAt: new Date()

                    });


                    await doc.save({ session });


                    return {

                        status: 201,

                        data: {

                            invoice: serialize(doc)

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

        return handleError(res, error);

    }
}


// Retrieve invoices

async function readInvoices(req, res, detail) {

    res.set("Cache-Control", "no-store");


    const {

        invoiceId

    } = req.params;


    const {

        studentMembershipId,

        page = "1"

    } = req.query;


    // Validate resource IDs

    if (

        !validId(req.params.batchId) ||

        (detail && !validId(invoiceId))

    ) {

        return fail(

            res,

            400,

            "Invalid batch or invoice ID."

        );
    }


    // Validate pagination and student filters

    if (

        !detail &&

        (

            typeof page !== "string" ||

            !/^[1-9]\d{0,3}$/.test(page) ||

            (

                studentMembershipId !== undefined &&

                (

                    typeof studentMembershipId !== "string" ||

                    !validId(studentMembershipId)

                )

            )

        )

    ) {

        return fail(

            res,

            400,

            "Invalid page or student membership ID."

        );
    }


    try {

        const result =
            await mongoose.connection.transaction(

                async session => {


                    // Verify administrator

                    if (!await activeAdmin(req, session)) {

                        return reject(

                            403,

                            "Invoice access denied."

                        );
                    }


                    // Verify batch

                    if (!await Batch.exists(

                        batchScope(req)

                    ).session(session)) {

                        return reject(

                            404,

                            "Batch not found."

                        );
                    }


                    // Retrieve individual invoice

                    if (detail) {

                        const doc = await Invoice.findOne({

                            ...scope(req),

                            _id: invoiceId

                        })
                            .session(session)
                            .lean();


                        return doc

                            ? {

                                status: 200,

                                data: {

                                    invoice: serialize(doc)

                                }

                            }

                            : reject(

                                404,

                                "Invoice not found."

                            );
                    }


                    // Construct invoice list filter

                    const filter = scope(req);


                    if (studentMembershipId !== undefined) {

                        filter.studentMembershipId =
                            studentMembershipId;

                    }


                    // Retrieve paginated invoices

                    const rows = await Invoice.find(filter)

                        .sort({

                            issuedAt: -1,

                            _id: -1

                        })

                        .skip((Number(page) - 1) * 50)

                        .limit(51)

                        .session(session)

                        .lean();


                    return {

                        status: 200,

                        data: {

                            invoices: rows
                                .slice(0, 50)
                                .map(serialize),

                            page: Number(page),

                            hasMore: rows.length > 50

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

        return handleError(res, error);

    }
}


// Configure invoice terms once,
// before recording any payment.

async function configureInvoiceTerms(req, res) {

    res.set("Cache-Control", "no-store");


    // Validate resource IDs

    if (![

        req.params.batchId,

        req.params.invoiceId

    ].every(validId)) {

        return fail(

            res,

            400,

            "Invalid batch or invoice ID."

        );
    }


    // Validate discount and installment payload

    const parsed = configureInvoiceTermsSchema.safeParse(

        req.body

    );


    if (!parsed.success) {

        return fail(

            res,

            400,

            "Invalid invoice terms payload."

        );
    }


    try {

        const result =
            await mongoose.connection.transaction(

                async session => {


                    // Verify administrator

                    if (!await activeAdmin(req, session)) {

                        return reject(

                            403,

                            "Invoice access denied."

                        );
                    }


                    // Retrieve batch

                    const batch = await Batch.findOne(

                        batchScope(req)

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

                    const doc = await Invoice.findOne({

                        ...scope(req),

                        _id: req.params.invoiceId

                    }).session(session);


                    if (!doc) {

                        return reject(

                            404,

                            "Invoice not found."

                        );
                    }


                    // Verify existing financial integrity

                    invoiceFinancials(doc);


                    // Prevent changes after configuration or payment

                    if (

                        doc.amountPaidPaise !== 0 ||

                        doc.terms != null

                    ) {

                        return reject(

                            409,

                            "Invoice terms are locked after configuration or payment."

                        );
                    }


                    // Construct financial terms

                    const terms = {

                        ...parsed.data,

                        discountReason:
                            parsed.data.discountReason ?? null

                    };


                    // Verify financial totals and dates

                    if (!validTerms(doc, terms)) {

                        return reject(

                            400,

                            "Invalid discount or installment total/date for this invoice."

                        );
                    }


                    // Historical invoices can be adjusted even
                    // after the batch/template is archived.
                    // Future payment recording must use the
                    // same batch lock and invoice write.

                    const lock = await Batch.updateOne(

                        {

                            ...batchScope(req),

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


                    // Save discount, installments and audit metadata

                    doc.terms = {

                        ...terms,

                        configuredBy: req.user._id,

                        configuredAt: new Date()

                    };


                    await doc.save({ session });


                    return {

                        status: 200,

                        data: {

                            invoice: serialize(doc)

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

        return handleError(res, error);

    }
}


// Export controller functions

module.exports = {

    issueInvoice,

    configureInvoiceTerms,

    getInvoices: (req, res) =>
        readInvoices(req, res, false),

    getInvoiceDetails: (req, res) =>
        readInvoices(req, res, true)

};
