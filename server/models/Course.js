
const mongoose = require("mongoose");

const courseSchema = new mongoose.Schema({
    organizationId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Organization",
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

    description: {
        type: String,
        trim: true,
        maxlength: 1000,
        default: "",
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
    
    batchRevision: {
    type: Number,
    default: 0,
},
}, {
    timestamps: true,
    versionKey: false,
});

courseSchema.index(
    { organizationId: 1, code: 1 },
    { unique: true }
);

courseSchema.index({
    organizationId: 1,
    status: 1,
});

module.exports = mongoose.model("Course", courseSchema);
