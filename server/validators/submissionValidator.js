const { z } = require("zod");

const createSubmissionSchema = z.object({

    answer: z.string()
        .trim()
        .min(1)
        .max(10000),

}).strict();

module.exports = {
    createSubmissionSchema,
};