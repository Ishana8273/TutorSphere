const mongoose = require("mongoose");

const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const batchSchema = new mongoose.Schema(
  {
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
      immutable: true,
    },

    courseId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Course",
      required: true,
      immutable: true,
    },

    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 100,
    },

    code: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      match: /^[A-Z0-9][A-Z0-9_-]{1,19}$/,
    },

    capacity: {
      type: Number,
      required: true,
      min: 1,
      max: 500,
      validate: Number.isInteger,
    },

    activeEnrollmentCount: {
      type: Number,
      default: 0,
      min: 0,
      validate: Number.isInteger,
    },

    sessionRevision: {
      type: Number,
      default: 0,
    },

    days: {
      type: [
        {
          type: String,
          enum: DAYS,
        },
      ],
      required: true,
      validate: {
        validator: (days) =>
          Array.isArray(days) &&
          days.length > 0 &&
          new Set(days).size === days.length,

        message: "Choose unique class days.",
      },
    },

    assignmentRevision: {
      type: Number,
      default: 0,
    },

    examRevision: {
      type: Number,
      default: 0,
    },

    feeRevision: {
      type: Number,
      default: 0,
    },

    startTime: {
      type: String,
      required: true,
      match: TIME,
    },

    endTime: {
      type: String,
      required: true,
      match: TIME,
      validate: {
        validator: function (value) {
          const start =
            this instanceof mongoose.Query
              ? this.get("startTime")
              : this.startTime;

          return typeof start === "string" && value > start;
        },
        message: "End time must be after start time.",
      },
    },

    timeZone: {
      type: String,
      enum: ["Asia/Kolkata"],
      default: "Asia/Kolkata",
      immutable: true,
    },

    tutorMembershipId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Membership",
      default: null,
    },

    status: {
      type: String,
      enum: ["active", "archived"],
      default: "active",
      required: true,
    },

    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

batchSchema.index({ organizationId: 1, code: 1 }, { unique: true });

batchSchema.index({
  organizationId: 1,
  courseId: 1,
  status: 1,
});

module.exports = mongoose.model("Batch", batchSchema);
