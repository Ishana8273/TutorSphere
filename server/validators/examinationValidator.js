const { z } = require("zod");


const utcDate = z.string().refine(value => {

    if (!/^[1-9]\d{3}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) {
        return false;
    }

    const date = new Date(value);

    return Number.isFinite(date.getTime()) &&
        date.toISOString() === value;

}, {
    message: "Use a valid UTC ISO date and time.",
}).transform(value => new Date(value));


const paper = z.object({

    subject: z.string().trim().min(2).max(100),

    startAt: utcDate,

    endAt: utcDate,

    maxMarks: z.number().int().min(1).max(1000),

}).strict().refine(p => p.endAt > p.startAt, {
    message: "Paper end must be after start.",
});


const papers = z.array(paper).min(1).max(20).refine(rows => {

    const subjects = rows.map(
        p => p.subject.toLowerCase()
    );

    if (new Set(subjects).size !== rows.length) {
        return false;
    }

    const sorted = [...rows].sort(
        (a, b) => a.startAt - b.startAt
    );

    return sorted.every(
        (p, i) => i === 0 ||
            p.startAt >= sorted[i - 1].endAt
    );

}, {
    message: "Subject names must be unique and papers must not overlap.",
});


const fields = {

    title: z.string().trim().min(3).max(120),

    papers,

};


const createExaminationSchema =
    z.object(fields).strict();


const updateExaminationSchema =
    z.object(fields)
        .partial()
        .strict()
        .refine(data => Object.keys(data).length > 0, {
            message: "At least one field is required.",
        });


const scheduleExaminationSchema =
    z.object({}).strict();


module.exports = {
    createExaminationSchema,
    updateExaminationSchema,
    scheduleExaminationSchema,
};