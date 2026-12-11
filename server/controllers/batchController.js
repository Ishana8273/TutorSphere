const mongoose = require("mongoose");

const Batch = require("../models/Batch");
const Course = require("../models/Course");
const Membership = require("../models/Membership");
const User = require("../models/User");
const Assignment = require("../models/Assignment");
const Examination = require("../models/Examination");

const {
  createBatchSchema,
  updateBatchSchema,
  updateBatchStatusSchema,
} = require("../validators/batchValidator");

// ==========================================
// Common helper functions
// ==========================================

const fail = (res, status, message) =>
  res.status(status).json({
    success: false,
    message,
  });

const handleError = (res, error) => {
  if (error.code === 11000) {
    return fail(res, 409, "Batch code already exists in this organization.");
  }

  console.error("Batch error:", error.name, error.code || "");

  return fail(res, 500, "Unable to process batch request.");
};

const scope = (req) => ({
  _id: req.params.batchId,
  organizationId: req.tenant.organizationId,
});

const validId = (req) => mongoose.isObjectIdOrHexString(req.params.batchId);

const activeCourse = (organizationId, courseId) =>
  Course.exists({
    _id: courseId,
    organizationId,
    status: "active",
  });

const eligibleTutor = async (organizationId, tutorMembershipId) => {
  if (!tutorMembershipId) {
    return true;
  }

  const tutor = await Membership.findOne({
    _id: tutorMembershipId,
    organizationId,
    status: "active",
    roles: "tutor",
  })
    .select("userId")
    .lean();

  return (
    tutor &&
    (await User.exists({
      _id: tutor.userId,
      accountStatus: "active",
      roles: "tutor",
    }))
  );
};

const lockActiveCourse = async (organizationId, courseId, session) => {
  const result = await Course.updateOne(
    {
      _id: courseId,
      organizationId,
      status: "active",
    },
    {
      $inc: {
        batchRevision: 1,
      },
    },
    {
      session,
      timestamps: false,
    },
  );

  return result.matchedCount === 1;
};

// ==========================================
// 1. Create batch
// ==========================================

const createBatch = async (req, res) => {
  const parsed = createBatchSchema.safeParse(req.body);

  if (!parsed.success) {
    return fail(res, 400, "Invalid batch details.");
  }

  const organizationId = req.tenant.organizationId;

  try {
    const result = await mongoose.connection.transaction(async (session) => {
      if (
        !(await eligibleTutor(organizationId, parsed.data.tutorMembershipId))
      ) {
        return {
          status: 404,
          message: "Eligible tutor not found.",
        };
      }

      if (
        !(await lockActiveCourse(organizationId, parsed.data.courseId, session))
      ) {
        return {
          status: 404,
          message: "Active course not found.",
        };
      }

      const batch = new Batch({
        ...parsed.data,
        organizationId,
        createdBy: req.user._id,
      });

      await batch.save({ session });

      return {
        status: 201,
        batch,
      };
    });

    if (result.status !== 201) {
      return fail(res, result.status, result.message);
    }

    return res.status(201).json({
      success: true,
      message: "Batch created successfully.",
      data: {
        batch: result.batch,
      },
    });
  } catch (error) {
    return handleError(res, error);
  }
};

// ==========================================
// 2. Retrieve batches
// ==========================================

const getBatches = async (req, res) => {
  const status = req.query.status ?? "active";

  if (!["active", "archived"].includes(status)) {
    return fail(res, 400, "Invalid batch status filter.");
  }

  try {
    const batches = await Batch.find({
      organizationId: req.tenant.organizationId,
      status,
    })
      .sort({ createdAt: -1, _id: -1 })
      .lean();

    return res.status(200).json({
      success: true,
      message: "Batches retrieved successfully.",
      data: { batches },
    });
  } catch (error) {
    return handleError(res, error);
  }
};

// ==========================================
// 3. Retrieve batch details
// ==========================================

const getBatchDetails = async (req, res) => {
  if (!validId(req)) {
    return fail(res, 400, "Invalid batch ID.");
  }

  try {
    const batch = await Batch.findOne(scope(req)).lean();

    if (!batch) {
      return fail(res, 404, "Batch not found.");
    }

    return res.status(200).json({
      success: true,
      data: { batch },
    });
  } catch (error) {
    return handleError(res, error);
  }
};

// ==========================================
// 4. Update batch details
// ==========================================

const updateBatch = async (req, res) => {
  if (!validId(req)) {
    return fail(res, 400, "Invalid batch ID.");
  }

  const parsed = updateBatchSchema.safeParse(req.body);

  if (!parsed.success) {
    return fail(res, 400, "Invalid batch update.");
  }

  try {
    const filter = {
      ...scope(req),
      status: "active",
    };

    const existing = await Batch.findOne(filter)
      .select("courseId activeEnrollmentCount")
      .lean();

    if (!existing) {
      return fail(res, 404, "Active batch not found.");
    }

    if (!(await activeCourse(req.tenant.organizationId, existing.courseId))) {
      return fail(res, 409, "Restore the parent course first.");
    }

    if (
      !(await eligibleTutor(
        req.tenant.organizationId,
        parsed.data.tutorMembershipId,
      ))
    ) {
      return fail(res, 404, "Eligible tutor not found.");
    }

    // Capacity reduction protection
    if (parsed.data.capacity !== undefined) {
      const capacity = parsed.data.capacity;

      if ((existing.activeEnrollmentCount ?? 0) > capacity) {
        return fail(res, 409, "Capacity cannot be below active enrollments.");
      }

      // Atomic database-level protection
      filter.$or = [
        {
          activeEnrollmentCount: {
            $lte: capacity,
          },
        },
        {
          activeEnrollmentCount: {
            $exists: false,
          },
        },
      ];
    }

    const batch = await Batch.findOneAndUpdate(
      filter,
      {
        $set: parsed.data,
      },
      {
        new: true,
        runValidators: true,
      },
    );

    if (!batch) {
      if (
        parsed.data.capacity !== undefined &&
        (await Batch.exists({
          ...scope(req),
          status: "active",
        }))
      ) {
        return fail(res, 409, "Capacity cannot be below active enrollments.");
      }

      return fail(res, 404, "Active batch not found.");
    }

    return res.status(200).json({
      success: true,
      message: "Batch updated successfully.",
      data: { batch },
    });
  } catch (error) {
    return handleError(res, error);
  }
};
// ==========================================
// 5. Archive or restore batch
// ==========================================

const updateBatchStatus = async (req, res) => {
  if (!validId(req)) {
    return fail(res, 400, "Invalid batch ID.");
  }

  const parsed = updateBatchStatusSchema.safeParse(req.body);

  if (!parsed.success) {
    return fail(res, 400, "Invalid batch status.");
  }

  try {
    const result = await mongoose.connection.transaction(async (session) => {
      const filter = scope(req);

      const existing = await Batch.findOne(filter).session(session).lean();

      if (!existing) {
        return {
          status: 404,
          message: "Batch not found.",
        };
      }

      if (parsed.data.status === "archived" && existing.status === "active") {
        const pending = await Assignment.exists({
          organizationId: req.tenant.organizationId,

          batchId: existing._id,

          status: "published",

          dueAt: {
            $gt: new Date(),
          },
        }).session(session);

        if (pending) {
          return {
            status: 409,
            message:
              "Published assignment deadlines must pass before archiving this batch.",
          };
        }
      }

      if (
    parsed.data.status === "archived" &&
    existing.status === "active"
) {

    const upcomingExam = await Examination.exists({

        organizationId: req.tenant.organizationId,

        batchId: existing._id,

        status: "scheduled",

        "papers.endAt": {
            $gt: new Date(),
        },

    }).session(session);

    if (upcomingExam) {

        return {
            status: 409,
            message: "Scheduled examination papers must end before archiving this batch.",
        };

    }
}

      if (parsed.data.status === "active") {
        if (
          existing.status !== "active" &&
          !(await eligibleTutor(
            req.tenant.organizationId,
            existing.tutorMembershipId,
          ))
        ) {
          return {
            status: 409,
            message: "Assigned tutor is no longer eligible.",
          };
        }

        if (
          !(await lockActiveCourse(
            req.tenant.organizationId,
            existing.courseId,
            session,
          ))
        ) {
          return {
            status: 409,
            message: "Restore the parent course first.",
          };
        }
      }

      if (
        parsed.data.status === "archived" &&
        (existing.activeEnrollmentCount ?? 0) > 0
      ) {
        return {
          status: 409,
          message: "Withdraw active enrollments before archiving this batch.",
        };
      }

      const batch = await Batch.findOneAndUpdate(
        filter,
        {
          $set: {
            status: parsed.data.status,
          },
        },
        {
          new: true,
          runValidators: true,
          session,
        },
      );

      if (!batch) {
        return {
          status: 404,
          message: "Batch not found.",
        };
      }

      return {
        status: 200,
        batch,
      };
    });

    if (result.status !== 200) {
      return fail(res, result.status, result.message);
    }

    return res.status(200).json({
      success: true,
      message: "Batch status updated successfully.",
      data: {
        batch: result.batch,
      },
    });
  } catch (error) {
    return handleError(res, error);
  }
};

// ==========================================
// Controller exports
// ==========================================

module.exports = {
  createBatch,
  getBatches,
  getBatchDetails,
  updateBatch,
  updateBatchStatus,
};
