const mongoose = require("mongoose");
const { ObjectId } = mongoose.Schema.Types;

// Persist read acknowledgements only. Academic content is derived afresh
// from the authoritative documents, never copied to a recipient mailbox.
const schema = new mongoose.Schema({
    organizationId: { type: ObjectId, required: true, immutable: true },
    membershipId: { type: ObjectId, required: true, immutable: true },
    role: { type: String, enum: ["admin", "tutor", "student", "parent"], required: true, immutable: true },
    eventKey: { type: String, required: true, immutable: true, match: /^[a-f0-9]{64}$/ },
    readAt: { type: Date, required: true, immutable: true },
    expiresAt: { type: Date, required: true, immutable: true }
}, { versionKey: false });

schema.index({ organizationId: 1, membershipId: 1, role: 1, eventKey: 1 }, { unique: true });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model("Notification", schema);
