
const { z } = require("zod");

const gradeSubmissionSchema = z.object({

    marks: z.number()
        .int()
        .min(0)
        .max(1000),

    feedback: z.string()
        .trim()
        .min(1)
        .max(5000),

}).strict();

module.exports = {
    gradeSubmissionSchema,
};
