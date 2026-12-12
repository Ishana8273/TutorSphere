
const mongoose = require("mongoose");

const FeeStructure = require("../models/FeeStructure");
const Batch = require("../models/Batch");
const Course = require("../models/Course");
const Membership = require("../models/Membership");
const User = require("../models/User");

const {
    createFeeStructureSchema,
    updateFeeStructureSchema,
    changeFeeStructureStatusSchema,
} = require("../validators/feeStructureValidator");

// Common helpers

const validId = id =>
    mongoose.isObjectIdOrHexString(id);

const fail = (res, status, message) =>
    res.status(status).json({
        success: false,
        message,
    });

const reject = (status, message) => ({
    status,
    message,
});

const scope = req => ({

    organizationId: req.tenant.organizationId,

    batchId: req.params.batchId,

});

const batchScope = req => ({

    organizationId: req.tenant.organizationId,

    _id: req.params.batchId,

});

// Calculate total fee on server

function serialize(row) {

    const data = typeof row.toObject === "function"
        ? row.toObject()
        : row;

    return {

        ...data,

        totalAmountPaise: data.components.reduce(
            (sum, c) => sum + c.amountPaise,
            0
        ),

    };
}

// Error handling

function handleError(res, error) {

    if (error.code === 11000) {

        return fail(
            res,
            409,
            "Fee structure code already exists in this organization."
        );
    }

    console.error(
        "Fee structure error:",
        error.name,
        error.code || ""
    );

    return fail(
        res,
        500,
        "Unable to process fee structure request."
    );
}

// Verify active administrator

async function activeAdmin(req, session) {

    const member = await Membership.exists({

        _id: req.tenant.membership._id,

        organizationId: req.tenant.organizationId,

        userId: req.user._id,

        roles: "admin",

        status: "active",

    }).session(session);

    return Boolean(member && await User.exists({

        _id: req.user._id,

        accountStatus: "active",

    }).session(session));
}

// Transactional fee structure management

async function mutate(req, res, action) {

    res.set("Cache-Control", "no-store");

    if (
        !validId(req.params.batchId) ||
        (
            action !== "create" &&
            !validId(req.params.feeStructureId)
        )
    ) {

        return fail(
            res,
            400,
            "Invalid batch or fee structure ID."
        );
    }

    const schema = action === "create"
        ? createFeeStructureSchema
        : action === "edit"
            ? updateFeeStructureSchema
            : changeFeeStructureStatusSchema;

    const parsed = schema.safeParse(req.body);

    if (!parsed.success) {

        return fail(
            res,
            400,
            "Invalid fee structure payload."
        );
    }

    try {

        const result =
            await mongoose.connection.transaction(

                async session => {

                    if (!await activeAdmin(req, session)) {

                        return reject(
                            403,
                            "Fee structure access denied."
                        );
                    }

                    const filter = batchScope(req);

                    const batch = await Batch.findOne(filter)
                        .session(session)
                        .lean();

                    if (!batch) {

                        return reject(
                            404,
                            "Batch not found."
                        );
                    }

                    let doc;

                    if (action !== "create") {

                        doc = await FeeStructure.findOne({

                            ...scope(req),

                            _id: req.params.feeStructureId,

                        }).session(session);

                        if (!doc) {

                            return reject(
                                404,
                                "Fee structure not found."
                            );
                        }

                        if (
                            action === "edit" &&
                            doc.status !== "draft"
                        ) {

                            return reject(
                                409,
                                "Only draft fee structures may be edited."
                            );
                        }

                        if (action === "status") {

                            // Idempotent status request

                            if (doc.status === parsed.data.status) {

                                return {
                                    status: 200,
                                    feeStructure: serialize(doc),
                                };
                            }

                            const allowed = (

                                doc.status === "draft" &&
                                parsed.data.status === "active"

                            ) || (

                                doc.status === "active" &&
                                parsed.data.status === "archived"

                            );

                            if (!allowed) {

                                return reject(
                                    409,
                                    "Invalid fee structure status transition."
                                );
                            }
                        }
                    }

                    // Archiving is allowed even for archived batches

                    const retiring =
                        action === "status" &&
                        parsed.data.status === "archived";

                    if (!retiring) {

                        if (batch.status !== "active") {

                            return reject(
                                409,
                                "An active batch is required."
                            );
                        }

                        if (!await Course.exists({

                            _id: batch.courseId,

                            organizationId: batch.organizationId,

                            status: "active",

                        }).session(session)) {

                            return reject(
                                409,
                                "Parent course is not active."
                            );
                        }
                    }

                    // Coordinate concurrent financial operations

                    const lock = await Batch.updateOne(

                        {
                            ...filter,
                            status: batch.status,
                        },

                        {
                            $inc: {
                                feeRevision: 1,
                            },
                        },

                        {
                            session,
                            timestamps: false,
                        }
                    );

                    if (lock.matchedCount !== 1) {

                        return reject(
                            409,
                            "Batch unavailable."
                        );
                    }

                    // Create draft

                    if (action === "create") {

                        doc = new FeeStructure({

                            ...scope(req),

                            ...parsed.data,

                            createdBy: req.user._id,

                        });

                    // Edit draft

                    } else if (action === "edit") {

                        doc.set(parsed.data);

                    // Activate fee structure

                    } else if (parsed.data.status === "active") {

                        doc.status = "active";

                        doc.activatedAt = new Date();

                        doc.activatedBy = req.user._id;

                    // Archive fee structure

                    } else {

                        doc.status = "archived";

                        doc.archivedAt = new Date();

                        doc.archivedBy = req.user._id;
                    }

                    await doc.save({ session });

                    return {

                        status: action === "create"
                            ? 201
                            : 200,

                        feeStructure: serialize(doc),

                    };
                },

                {
                    readConcern: {
                        level: "snapshot",
                    },
                }
            );

        if (!result.feeStructure) {

            return fail(
                res,
                result.status,
                result.message
            );
        }

        return res.status(result.status).json({

            success: true,

            data: {
                feeStructure: result.feeStructure,
            },

        });

    } catch (error) {

        return handleError(res, error);
    }
}

// Retrieve fee structures

async function getFeeStructures(req, res) {

    res.set("Cache-Control", "no-store");

    if (!validId(req.params.batchId)) {

        return fail(
            res,
            400,
            "Invalid batch ID."
        );
    }

    const {
        status,
        page = "1",
    } = req.query;

    if (
        status !== undefined &&
        !["draft", "active", "archived"].includes(status)
    ) {

        return fail(
            res,
            400,
            "Invalid fee structure status filter."
        );
    }

    if (
        typeof page !== "string" ||
        !/^[1-9]\d{0,3}$/.test(page)
    ) {

        return fail(
            res,
            400,
            "Invalid page."
        );
    }

    try {

        if (!await Batch.exists(batchScope(req))) {

            return fail(
                res,
                404,
                "Batch not found."
            );
        }

        const filter = scope(req);

        if (status !== undefined) {
            filter.status = status;
        }

        const rows = await FeeStructure.find(filter)

            .sort({
                createdAt: -1,
                _id: -1,
            })

            .skip((Number(page) - 1) * 50)

            .limit(51)

            .lean();

        return res.status(200).json({

            success: true,

            data: {

                feeStructures: rows
                    .slice(0, 50)
                    .map(serialize),

                page: Number(page),

                hasMore: rows.length > 50,

            },
        });

    } catch (error) {

        return handleError(res, error);
    }
}

// Retrieve individual fee structure

async function getFeeStructureDetails(req, res) {

    res.set("Cache-Control", "no-store");

    if (
        ![
            req.params.batchId,
            req.params.feeStructureId,
        ].every(validId)
    ) {

        return fail(
            res,
            400,
            "Invalid batch or fee structure ID."
        );
    }

    try {

        const doc = await FeeStructure.findOne({

            ...scope(req),

            _id: req.params.feeStructureId,

        }).lean();

        if (!doc) {

            return fail(
                res,
                404,
                "Fee structure not found."
            );
        }

        return res.status(200).json({

            success: true,

            data: {
                feeStructure: serialize(doc),
            },

        });

    } catch (error) {

        return handleError(res, error);
    }
}

// Export controller functions

module.exports = {

    createFeeStructure: (req, res) =>
        mutate(req, res, "create"),

    getFeeStructures,

    getFeeStructureDetails,

    updateFeeStructure: (req, res) =>
        mutate(req, res, "edit"),

    updateFeeStructureStatus: (req, res) =>
        mutate(req, res, "status"),

};