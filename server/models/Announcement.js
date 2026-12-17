const mongoose = require("mongoose");
const { ObjectId } = mongoose.Schema.Types;
const schema = new mongoose.Schema({
    organizationId: { type: ObjectId, required: true, immutable: true },
    authorMembershipId: { type: ObjectId, required: true, immutable: true },
    batchId: { type: ObjectId, default: null, immutable: true },
    audienceRoles: {
        type: [{ type: String, enum: ["admin", "tutor", "student", "parent"] }],
        required: true, immutable: true,
        validate: rows => rows.length >= 1 && rows.length <= 4 &&
            new Set(rows).size === rows.length
    },
    requestId: { type: String, required: true, immutable: true },
    title: { type: String, required: true, trim: true, minlength: 3, maxlength: 120, immutable: true },
    body: { type: String, required: true, trim: true, minlength: 1, maxlength: 1500, immutable: true },
    status: { type: String, enum: ["active", "archived"], default: "active", required: true },
    archivedAt: Date
}, { timestamps: true, versionKey: false });

schema.index({ organizationId: 1, authorMembershipId: 1, requestId: 1 }, { unique: true });
schema.index({ organizationId: 1, status: 1, audienceRoles: 1, createdAt: -1, _id: -1 });
schema.index({ organizationId: 1, authorMembershipId: 1, createdAt: -1, _id: -1 });
module.exports = mongoose.model("Announcement", schema);
