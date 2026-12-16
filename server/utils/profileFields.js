// Shared server-side definition of editable personal profile fields.
const fields = Object.freeze({
    student: Object.freeze({
        grade: 60,
        educationBoard: 80,
        subjects: 200,
        learningGoals: 500,
        preferredLanguage: 60
    }),
    tutor: Object.freeze({
        qualifications: 200,
        specialization: 120,
        subjects: 200,
        experience: 100,
        teachingMode: 60,
        biography: 1000
    }),
    parent: Object.freeze({
        preferredLanguage: 60,
        communicationPreference: 60,
        supportGoals: 500
    })
});

module.exports = fields;
