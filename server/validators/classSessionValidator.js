
const { z } = require("zod");


const createClassSessionSchema = z.object({

    date: z.string().refine(value => {

        if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) {
            return false;
        }

        const date = new Date(
            value + "T00:00:00.000Z"
        );

        return Number.isFinite(date.getTime()) &&
            date.toISOString().slice(0, 10) === value;

    }, {
        message: "Use a valid YYYY-MM-DD date.",
    }),

}).strict();


module.exports = {
    createClassSessionSchema,
};
