
const mongoose = require("mongoose");

const Assignment = require("../models/Assignment");
const Batch = require("../models/Batch");
const Course = require("../models/Course");
const Enrollment = require("../models/Enrollment");
const Membership = require("../models/Membership");
const User = require("../models/User");

const {
    createAssignmentSchema,
    updateAssignmentSchema,
    publishAssignmentSchema,
} = require("../validators/assignmentValidator");


// ==========================================
// Common helper functions
// ==========================================

const validId = id =>
    mongoose.isObjectIdOrHexString(id);


const fail = (res, status, message) =>
    res.status(status).json({
        success: false,
        message,
    });


const errorResult = (status, message) => ({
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


const handleError = (res, error) => {

    console.error(
        "Assignment error:",
        error.name,
        error.code || ""
    );

    return fail(
        res,
        500,
        "Unable to process assignment request."
    );
};


// ==========================================
// Retrieve eligible enrolled students
// ==========================================

const getEligibleStudents = async (req, session) => {

    const rows = await Enrollment.find({
        ...scope(req),
        status: "active",
    })
        .select("studentMembershipId")
        .session(session)
        .lean();


    const members = await Membership.find({

        organizationId: req.tenant.organizationId,

        _id: {
            $in: rows.map(
                row => row.studentMembershipId
            ),
        },

        roles: "student",

        status: "active",

    })
        .select("userId")
        .session(session)
        .lean();


    const users = await User.find({

        _id: {
            $in: members.map(
                member => member.userId
            ),
        },

        roles: "student",

        accountStatus: "active",

    })
        .select("_id")
        .session(session)
        .lean();


    const eligible = new Set(
        users.map(user => String(user._id))
    );


    return members

        .filter(member =>
            eligible.has(String(member.userId))
        )

        .map(member => member._id);
};


// ==========================================
// Shared transactional mutation function
// ==========================================

const mutateAssignment = async (
    req, res, action
) => {

    res.set("Cache-Control", "no-store");

    if (
        !validId(req.params.batchId) ||
        (
            action !== "create" &&
            !validId(req.params.assignmentId)
        )
    ) {
        return fail(
            res,
            400,
            "Invalid batch or assignment ID."
        );
    }


    const schema = action === "create"

        ? createAssignmentSchema

        : action === "edit"

            ? updateAssignmentSchema

            : publishAssignmentSchema;


    const parsed = schema.safeParse(
        req.body === undefined && action === "publish"
            ? {}
            : req.body
    );


    if (!parsed.success) {
        return fail(
            res,
            400,
            "Invalid assignment payload."
        );
    }


    try {

        const result = await mongoose.connection.transaction(
            async session => {

                const filter = {
                    ...batchScope(req),
                    status: "active",
                };


                const batch = await Batch.findOne(filter)
                    .session(session)
                    .lean();


                if (!batch) {
                    return errorResult(
                        404,
                        "Active batch not found."
                    );
                }


                // Verify parent course

                const course = await Course.exists({

                    _id: batch.courseId,

                    organizationId: batch.organizationId,

                    status: "active",

                }).session(session);


                if (!course) {
                    return errorResult(
                        409,
                        "Parent course is not active."
                    );
                }


                let assignment;


                // Create new draft

                if (action === "create") {

                    assignment = new Assignment({

                        ...scope(req),

                        ...parsed.data,

                        createdBy: req.user._id,

                    });

                } else {

                    // Retrieve existing assignment

                    assignment = await Assignment.findOne({

                        ...scope(req),

                        _id: req.params.assignmentId,

                    }).session(session);


                    if (!assignment) {
                        return errorResult(
                            404,
                            "Assignment not found."
                        );
                    }


                    if (assignment.status !== "draft") {

                        if (action === "publish") {
                            return {
                                status: 200,
                                assignment,
                            };
                        }

                        return errorResult(
                            409,
                            "Published assignments cannot be edited."
                        );
                    }
                }


                // Validate new or changed deadline

                if (
                    parsed.data.dueAt &&
                    parsed.data.dueAt.getTime() <= Date.now()
                ) {
                    return errorResult(
                        400,
                        "Deadline must be in the future."
                    );
                }


                // Update draft

                if (action === "edit") {
                    assignment.set(parsed.data);
                }


                // Publish assignment

                if (action === "publish") {

                    const ids = await getEligibleStudents(
                        req,
                        session
                    );

                    const now = new Date();


                    if (assignment.dueAt <= now) {
                        return errorResult(
                            409,
                            "Extend the deadline before publishing."
                        );
                    }


                    if (!ids.length) {
                        return errorResult(
                            409,
                            "No eligible enrolled students."
                        );
                    }


                    if (ids.length > 500) {
                        return errorResult(
                            409,
                            "Roster exceeds supported size."
                        );
                    }


                    assignment.studentMembershipIds = ids;

                    assignment.status = "published";

                    assignment.publishedAt = now;

                    assignment.publishedBy = req.user._id;
                }


                // Coordinate concurrent batch changes

                const lock = await Batch.updateOne(

                    filter,

                    {
                        $inc: {
                            assignmentRevision: 1,
                        },
                    },

                    {
                        session,
                        timestamps: false,
                    }
                );


                if (lock.matchedCount !== 1) {
                    return errorResult(
                        409,
                        "Batch unavailable."
                    );
                }


                // Save assignment

                await assignment.save({ session });


                return {

                    status: action === "create"
                        ? 201
                        : 200,

                    assignment,

                };
            }
        );


        if (!result.assignment) {
            return fail(
                res,
                result.status,
                result.message
            );
        }


        return res.status(result.status).json({

            success: true,

            data: {
                assignment: result.assignment,
            },

        });

    } catch (error) {
        return handleError(res, error);
    }
};


// ==========================================
// 1. Create assignment
// ==========================================

const createAssignment = (req, res) =>
    mutateAssignment(req, res, "create");


// ==========================================
// 2. Edit draft
// ==========================================

const updateAssignment = (req, res) =>
    mutateAssignment(req, res, "edit");


// ==========================================
// 3. Publish assignment
// ==========================================

const publishAssignment = (req, res) =>
    mutateAssignment(req, res, "publish");


// ==========================================
// 4. Retrieve assignments with pagination
// ==========================================

const getAssignments = async (req, res) => {

    res.set("Cache-Control", "no-store");


    if (!validId(req.params.batchId)) {
        return fail(res, 400, "Invalid batch ID.");
    }


    const {
        status,
        page = "1",
    } = req.query;


    if (
        status !== undefined &&
        !["draft", "published"].includes(status)
    ) {
        return fail(
            res,
            400,
            "Invalid assignment status filter."
        );
    }


    if (
        typeof page !== "string" ||
        !/^[1-9]\d{0,3}$/.test(page)
    ) {
        return fail(res, 400, "Invalid page.");
    }


    try {

        if (!await Batch.exists(batchScope(req))) {
            return fail(res, 404, "Batch not found.");
        }


        const filter = scope(req);


        if (status !== undefined) {
            filter.status = status;
        }


        const rows = await Assignment.find(filter)

            .select(
                "title maxMarks dueAt status publishedAt createdAt"
            )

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

                assignments: rows.slice(0, 50),

                page: Number(page),

                hasMore: rows.length > 50,

            },

        });

    } catch (error) {
        return handleError(res, error);
    }
};


// ==========================================
// 5. Retrieve assignment details
// ==========================================

const getAssignmentDetails = async (req, res) => {

    res.set("Cache-Control", "no-store");


    if (
        !validId(req.params.batchId) ||
        !validId(req.params.assignmentId)
    ) {
        return fail(
            res,
            400,
            "Invalid batch or assignment ID."
        );
    }


    try {

        const assignment = await Assignment.findOne({

            ...scope(req),

            _id: req.params.assignmentId,

        }).lean();


        if (!assignment) {
            return fail(
                res,
                404,
                "Assignment not found."
            );
        }


        return res.status(200).json({

            success: true,

            data: {
                assignment,
            },

        });

    } catch (error) {
        return handleError(res, error);
    }
};


module.exports = {
    createAssignment,
    getAssignments,
    getAssignmentDetails,
    updateAssignment,
    publishAssignment,
};
