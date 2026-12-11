const mongoose = require("mongoose");

const { ObjectId } = mongoose.Schema.Types;

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const rosterEntry = new mongoose.Schema(
  {
    studentMembershipId: {
      type: ObjectId,
      ref: "Membership",
      required: true,
    },

    status: {
      type: String,
      enum: ["unmarked", "present", "absent", "late", "excused"],
      default: "unmarked",
      required: true,
    },

    markedBy: {
      type: ObjectId,
      ref: "User",
    },

    markedAt: {
      type: Date,
    },
  },
  {
    _id: false,
  },
);

const classSessionSchema = new mongoose.Schema(
  {
    organizationId: {
      type: ObjectId,
      ref: "Organization",
      required: true,
      immutable: true,
    },

    batchId: {
      type: ObjectId,
      ref: "Batch",
      required: true,
      immutable: true,
    },

    date: {
      type: String,
      required: true,
      immutable: true,
      match: /^\d{4}-\d{2}-\d{2}$/,
    },

    startTime: {
      type: String,
      required: true,
      match: TIME,
      immutable: true,
    },

    endTime: {
      type: String,
      required: true,
      match: TIME,
      immutable: true,
    },

    timeZone: {
      type: String,
      enum: ["Asia/Kolkata"],
      required: true,
      immutable: true,
    },

    roster: {
      type: [rosterEntry],
      required: true,

      validate: (rows) =>
        rows.length > 0 &&
        rows.length <= 500 &&
        new Set(rows.map((row) => String(row.studentMembershipId))).size ===
          rows.length,
    },

    status: {
      type: String,
      enum: ["open", "finalized"],
      default: "open",
      required: true,
    },

    createdBy: {
      type: ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },

    finalizedBy: {
      type: ObjectId,
      ref: "User",
    },

    finalizedAt: {
      type: Date,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

classSessionSchema.index(
  {
    organizationId: 1,
    batchId: 1,
    date: 1,
  },
  {
    unique: true,
  },
);

classSessionSchema.index({
    organizationId: 1,
    "roster.studentMembershipId": 1,
    status: 1,
    date: 1,
});

module.exports = mongoose.model("ClassSession", classSessionSchema);
