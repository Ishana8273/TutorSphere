
const mongoose = require("mongoose");
const Course = require("../models/Course");
const Batch = require("../models/Batch");

const {
    createCourseSchema,
    updateCourseSchema,
    updateCourseStatusSchema,
} = require("../validators/courseValidator");


// ==========================================
// Common helper functions
// ==========================================

const handleCourseError = (res, error) => {
    if (error.code === 11000) {
        return res.status(409).json({
            success: false,
            message: "Course code already exists in this organization.",
        });
    }

    console.error(
        "Course error:",
        error.name,
        error.code || ""
    );

    return res.status(500).json({
        success: false,
        message: "Unable to process course request.",
    });
};


const isAdmin = req =>
    req.tenant.membership.roles.includes("admin");


const invalidId = res => res.status(400).json({
    success: false,
    message: "Invalid course ID.",
});


const notFound = res => res.status(404).json({
    success: false,
    message: "Course not found.",
});


const courseScope = req => ({
    _id: req.params.courseId,
    organizationId: req.tenant.organizationId,
});


// ==========================================
// 1. Create course
// ==========================================

const createCourse = async (req, res) => {

    const parsed = createCourseSchema.safeParse(req.body);

    if (!parsed.success) {
        return res.status(400).json({
            success: false,
            message: "Invalid course details.",
        });
    }

    try {

        const course = await Course.create({
            ...parsed.data,
            organizationId: req.tenant.organizationId,
            createdBy: req.user._id,
        });

        return res.status(201).json({
            success: true,
            message: "Course created successfully.",
            data: { course },
        });

    } catch (error) {

        return handleCourseError(res, error);
    }
};


// ==========================================
// 2. Retrieve organization courses
// ==========================================

const getCourses = async (req, res) => {

    const status = req.query.status ?? "active";

    if (!["active", "archived"].includes(status)) {
        return res.status(400).json({
            success: false,
            message: "Invalid course status filter.",
        });
    }

    if (status === "archived" && !isAdmin(req)) {
        return res.status(403).json({
            success: false,
            message: "Insufficient organization permissions.",
        });
    }

    try {

        const courses = await Course.find({
            organizationId: req.tenant.organizationId,
            status,
        })
            .select("name code description status createdAt")
            .sort({ createdAt: -1, _id: -1 })
            .lean();

        return res.status(200).json({
            success: true,
            message: "Courses retrieved successfully.",
            data: { courses },
        });

    } catch (error) {

        return handleCourseError(res, error);
    }
};


// ==========================================
// 3. Retrieve individual course details
// ==========================================

const getCourseDetails = async (req, res) => {

    if (!mongoose.isObjectIdOrHexString(req.params.courseId)) {
        return invalidId(res);
    }

    try {

        const filter = courseScope(req);

        if (!isAdmin(req)) {
            filter.status = "active";
        }

        const course = await Course.findOne(filter)
            .select("name code description status createdAt updatedAt")
            .lean();

        if (!course) {
            return notFound(res);
        }

        return res.status(200).json({
            success: true,
            data: { course },
        });

    } catch (error) {

        return handleCourseError(res, error);
    }
};


// ==========================================
// 4. Update course details
// ==========================================

const updateCourse = async (req, res) => {

    if (!mongoose.isObjectIdOrHexString(req.params.courseId)) {
        return invalidId(res);
    }

    const parsed = updateCourseSchema.safeParse(req.body);

    if (!parsed.success) {
        return res.status(400).json({
            success: false,
            message: "Invalid course update.",
        });
    }

    try {

        const course = await Course.findOneAndUpdate(
            {
                ...courseScope(req),
                status: "active",
            },
            {
                $set: parsed.data,
            },
            {
                new: true,
                runValidators: true,
            }
        );

        if (!course) {
            return notFound(res);
        }

        return res.status(200).json({
            success: true,
            message: "Course updated successfully.",
            data: { course },
        });

    } catch (error) {

        return handleCourseError(res, error);
    }
};


// ==========================================
// 5. Archive or restore course
// ==========================================


const updateCourseStatus = async (req, res) => {

    if (!mongoose.isObjectIdOrHexString(req.params.courseId)) {
        return invalidId(res);
    }

    const parsed = updateCourseStatusSchema.safeParse(req.body);

    if (!parsed.success) {
        return res.status(400).json({
            success: false,
            message: "Invalid course status.",
        });
    }

    try {

        const course = await mongoose.connection.transaction(
            async session => {

                const updated = await Course.findOneAndUpdate(
                    courseScope(req),
                    {
                        $set: {
                            status: parsed.data.status,
                        },
                        $inc: {
                            batchRevision: 1,
                        },
                    },
                    {
                        new: true,
                        runValidators: true,
                        session,
                    }
                );

                if (!updated) return null;

                if (parsed.data.status === "archived") {

                    const activeBatch = await Batch.exists({
                        organizationId: req.tenant.organizationId,
                        courseId: updated._id,
                        status: "active",
                    }).session(session);

                    if (activeBatch) {

                        const error = new Error(
                            "Active batches exist."
                        );

                        error.code = "ACTIVE_BATCHES_EXIST";

                        throw error;
                    }
                }

                return updated;
            }
        );

        if (!course) return notFound(res);

        return res.status(200).json({
            success: true,
            message: "Course status updated successfully.",
            data: { course },
        });

    } catch (error) {

        if (error.code === "ACTIVE_BATCHES_EXIST") {
            return res.status(409).json({
                success: false,
                message: "Archive all active batches before archiving this course.",
            });
        }

        return handleCourseError(res, error);
    }
};



// ==========================================
// Controller exports
// ==========================================

module.exports = {
    createCourse,
    getCourses,
    getCourseDetails,
    updateCourse,
    updateCourseStatus,
};
