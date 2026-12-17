const mongoose = require("mongoose");
const { ObjectId } = mongoose.Schema.Types;
const schema = new mongoose.Schema({
    organizationId: { type: ObjectId, required: true, immutable: true },
    membershipId: { type: ObjectId, required: true, immutable: true },
    role: { type: String, enum: ["admin", "tutor", "student", "parent"], required: true, immutable: true },
    assignments: { type: Boolean, required: true, default: true },
    attendance: { type: Boolean, required: true, default: true },
    examinations: { type: Boolean, required: true, default: true },
    announcements: { type: Boolean, required: true, default: true },
    reminders: { type: Boolean, required: true, default: true }
}, { timestamps: true, versionKey: false });

schema.index({ organizationId: 1, membershipId: 1, role: 1 }, { unique: true });
module.exports = mongoose.model("NotificationPreference", schema);
