'use strict';

const { setTimeout: sleep } = require('node:timers/promises');
const { requireSafe } = require('./isolation.cjs');

const DAY = 86400000;
const IST = 19800000;
const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const fresh = { noStore: true };

function same(actual, expected, label) {
    requireSafe(actual === expected, label);
}

function id(value) {
    requireSafe(typeof value === 'string' && /^[a-f0-9]{24}$/i.test(value),
        'Expected valid returned record ID.');
    return value;
}

function orgPath(org, suffix = '') {
    return '/organizations/' + id(org) + suffix;
}

function batchPath(org, batch) {
    return orgPath(org, '/batches/' + id(batch));
}

function childPath(org, learner) {
    return orgPath(org, '/my-children/' + id(learner));
}

function exactly(rows, predicate, label) {
    requireSafe(Array.isArray(rows), label + ': array missing.');
    const matches = rows.filter(predicate);
    same(matches.length, 1, label + ': expected exactly one matching record.');
    return matches[0];
}

function onlyRoster(values, learner) {
    requireSafe(Array.isArray(values), 'Roster missing.');
    same(values.length, 1, 'Unexpected roster size.');
    same(values[0], learner, 'Wrong roster member.');
}

function istDay(epoch) {
    return new Date(epoch + IST).toISOString().slice(0, 10);
}

// Three completed calendar days in one month, including year/month boundaries.
function pastDates(now = Date.now()) {
    let last = Date.parse(istDay(now) + 'T00:00:00.000Z') - DAY;
    const first = new Date(last - 2 * DAY).toISOString().slice(0, 10);
    if (first.slice(0, 7) !== new Date(last).toISOString().slice(0, 7)) {
        const latest = new Date(last);
        last = Date.UTC(latest.getUTCFullYear(), latest.getUTCMonth(), 1) - DAY;
    }
    return [2, 1, 0].map(n => new Date(last - n * DAY).toISOString().slice(0, 10));
}

function makePapers(now = Date.now()) {
    const iso = seconds => new Date(now + seconds * 1000).toISOString();
    return [
        { subject: 'Mathematics', startAt: iso(120), endAt: iso(130), maxMarks: 100 },
        { subject: 'Science', startAt: iso(132), endAt: iso(142), maxMarks: 50 }
    ];
}

async function waitUntil(target, options = {}) {
    const clock = options.clock || Date.now;
    const pause = options.pause || sleep;
    const log = options.log || console.log;
    const remaining = target - clock();
    requireSafe(Number.isFinite(target) && remaining <= 180000,
        'Paper wait exceeds three-minute test safety bound.');
    // A monotonic countdown prevents unbounded waits if the wall clock changes.
    let budget = 180000;
    while (clock() < target) {
        const ms = Math.min(15000, target - clock(), budget);
        requireSafe(ms > 0, 'Paper wait budget exhausted.');
        log('Waiting for real examination end (' + Math.ceil((target - clock()) / 1000) + 's).');
        await pause(ms);
        budget -= ms;
    }
}

function verifyRoster(session, learner, state) {
    requireSafe(session && Array.isArray(session.roster), 'Session roster missing.');
    same(session.roster.length, 1, 'Unexpected attendance roster.');
    const row = session.roster[0];
    same(row.studentMembershipId, learner, 'Wrong attendance learner.');
    same(row.status, state, 'Wrong attendance state.');
}

function checkFields(actual, expected, label) {
    requireSafe(actual && typeof actual === 'object', label + ' missing.');
    for (const [key, value] of Object.entries(expected)) {
        same(actual[key], value, label + ': ' + key + ' mismatch.');
    }
}

function verifyAttendance(report, learner, dates) {
    checkFields(report, { studentMembershipId: learner, month: dates[0].slice(0, 7) }, 'Attendance report');
    checkFields(report.summary, {
        totalSessions: 3, present: 1, absent: 1, late: 0, excused: 1,
        applicableSessions: 2, attendancePercentage: 50
    }, 'Attendance summary');
    same(report.records.length, 3, 'Unexpected attendance record count.');
    for (const [index, status] of ['present', 'absent', 'excused'].entries()) {
        const row = exactly(report.records, x => x.date === dates[index], 'Attendance date');
        same(row.status, status, 'Incorrect date status.');
    }
}

function verifyProgress(report, learner, assignment, month) {
    checkFields(report, { studentMembershipId: learner, month }, 'Progress report');
    checkFields(report.summary, {
        totalAssignments: 1, evaluated: 1, completed: 1, notSubmitted: 0,
        submitted: 0, overdue: 0, marksObtained: 18, evaluatedMaxMarks: 20,
        completionPercentage: 100, performancePercentage: 90
    }, 'Assignment summary');
    same(report.records.length, 1, 'Unexpected assignment record count.');
    const row = exactly(report.records, x => x.assignmentId === assignment, 'Assignment report row');
    checkFields(row, { submissionStatus: 'evaluated', marks: 18, maxMarks: 20 }, 'Assignment report row');
}

function verifyResult(report, learner, exam) {
    checkFields(report, { studentMembershipId: learner }, 'Result report');
    checkFields(report.examination, { _id: exam, status: 'results_published' }, 'Result examination');
    checkFields(report.summary, {
        paperCount: 2, attended: 1, absent: 1,
        marksObtained: 80, totalMaxMarks: 150, percentage: 53.33
    }, 'Result summary');
    same(report.examination.papers.length, 2, 'Unexpected paper count.');
    const math = exactly(report.examination.papers, x => x.subject === 'Mathematics', 'Math paper');
    const science = exactly(report.examination.papers, x => x.subject === 'Science', 'Science paper');
    checkFields(math, { status: 'present', marks: 80, maxMarks: 100 }, 'Math result');
    checkFields(science, { status: 'absent', marks: null, maxMarks: 50 }, 'Science result');
    for (const paper of report.examination.papers) {
        requireSafe(!Object.hasOwn(paper, 'markedBy') && !Object.hasOwn(paper, 'studentMembershipId'),
            'Student report exposes staff/roster metadata.');
    }
}

async function runAcademic(ctx) {
    const { org, outside, learner, outsideStudent, teacher, guardian,
        admin, tutor, student, parent, invite, step } = ctx;
    const a = admin.client;
    const t = tutor.client;
    const s = student.client;
    const p = parent.client;
    const O = suffix => orgPath(org, suffix);
    const X = suffix => orgPath(outside, suffix);
    const C = suffix => childPath(org, learner) + suffix;
    const data = async (client, method, route, status = 200, body, options) =>
        (await client.request(method, route, status, body, options)).data;
    const get = (client, route, status = 200) => data(client, 'GET', route, status, undefined, fresh);

    const courseInput = {
        name: 'Integration Mathematics', code: 'ACA170', description: 'Synthetic test course'
    };
    const foreignCourse = await step('Create course in independent tenant', async () => {
        const result = await data(t, 'POST', X('/courses'), 201, courseInput);
        return id(result.course._id);
    });
    const course = await step('Same course code allowed in institute; duplicate and injected scope denied', async () => {
        const result = await data(a, 'POST', O('/courses'), 201, courseInput);
        await data(a, 'POST', O('/courses'), 409, courseInput);
        await data(a, 'POST', O('/courses'), 400, { ...courseInput, organizationId: outside });
        await data(s, 'POST', O('/courses'), 403, courseInput);
        checkFields(result.course, { organizationId: org, code: 'ACA170', status: 'active' }, 'Course');
        await get(a, O('/courses/' + foreignCourse), 404);
        return id(result.course._id);
    });
    await step('Student catalog has only institute course; admin edit observable', async () => {
        await data(a, 'PATCH', O('/courses/' + course), 200, { name: 'Integration Algebra' });
        const catalog = await get(s, O('/courses'));
        same(catalog.courses.length, 1, 'Course catalog scope mismatch.');
        checkFields(catalog.courses[0], { _id: course, name: 'Integration Algebra' }, 'Course catalog');
        const archived = await data(a, 'PATCH', O('/courses/' + course + '/status'), 200,
            { status: 'archived' });
        same(archived.course.status, 'archived', 'Course archive state mismatch.');
        await get(s, O('/courses/' + course), 404);
        const restored = await data(a, 'PATCH', O('/courses/' + course + '/status'), 200,
            { status: 'active' });
        same(restored.course.status, 'active', 'Course restoration state mismatch.');
    });
    const batchInput = {
        name: 'Integration Batch', code: 'B170', courseId: course,
        capacity: 1, days: DAYS, startTime: '09:00', endTime: '10:00',
        tutorMembershipId: teacher
    };
    const batch = await step('Batch requires valid schedule and same-tenant course/tutor', async () => {
        await data(a, 'POST', O('/batches'), 400, { ...batchInput, endTime: '08:00' });
        await data(a, 'POST', O('/batches'), 404, { ...batchInput, courseId: foreignCourse });
        const result = await data(a, 'POST', O('/batches'), 201, batchInput);
        checkFields(result.batch, { organizationId: org, courseId: course,
            tutorMembershipId: teacher, activeEnrollmentCount: 0 }, 'Batch');
        return id(result.batch._id);
    });
    const B = suffix => batchPath(org, batch) + suffix;
    await step('Assigned tutor sees batch, but lacks administrator mutation permissions', async () => {
        const catalog = await get(t, O('/my-teaching-batches'));
        exactly(catalog.batches, x => x._id === batch, 'Tutor batch');
        await data(t, 'PATCH', B(''), 403, { name: 'Unauthorized edit' });
        await get(t, X('/batches/' + batch), 404);
        await get(s, B(''), 403);
        await data(a, 'PATCH', O('/courses/' + course + '/status'), 409, { status: 'archived' });
    });
    const enrollment = await step('Enrollment rejects foreign ID and duplicate; increments capacity counter', async () => {
        await data(a, 'POST', B('/enrollments'), 404, { studentMembershipId: outsideStudent });
        const result = await data(a, 'POST', B('/enrollments'), 201, { studentMembershipId: learner });
        await data(a, 'POST', B('/enrollments'), 409, { studentMembershipId: learner });
        checkFields(result.enrollment, { studentMembershipId: learner, status: 'active' }, 'Enrollment');
        const info = await get(a, B(''));
        same(info.batch.activeEnrollmentCount, 1, 'Enrollment counter mismatch.');
        return id(result.enrollment._id);
    });
    const enrollmentRoute = B('/enrollments/' + enrollment + '/status');
    await step('Withdrawal/restoration preserves enrollment ID and exact seat count', async () => {
        for (const [status, count] of [['withdrawn', 0], ['active', 1]]) {
            const result = await data(a, 'PATCH', enrollmentRoute, 200, { status });
            checkFields(result.enrollment, { _id: enrollment, status }, 'Enrollment update');
            const info = await get(a, B(''));
            same(info.batch.activeEnrollmentCount, count, 'Enrollment seat count mismatch.');
        }
        await data(a, 'PATCH', B('/status'), 409, { status: 'archived' });
    });

    const dates = pastDates();
    const attendanceMonth = dates[0].slice(0, 7);
    const attendanceQuery = '/attendance?month=' + attendanceMonth;
    const ownAttendance = O('/my-attendance?month=' + attendanceMonth);
    const ownProgress = month => O('/my-academic-progress?month=' + month);
    const parentProgress = month => C('/academic-progress?month=' + month);
    const guardianRequest = O('/guardian-requests');
    await step('Unlinked parent cannot read child academics', async () => {
        await get(p, C(attendanceQuery), 404);
        await get(p, parentProgress(attendanceMonth), 404);
        await get(p, C('/examinations'), 404);
    });
    const request = await step('Guardian request requires student and independent administrator', async () => {
        const created = await data(p, 'POST', guardianRequest, 201,
            { studentMembershipId: learner, relationship: 'parent' });
        const route = guardianRequest + '/' + id(created.request._id) + '/decision';
        await data(a, 'PATCH', route, 409, { action: 'approve', relationshipVerified: true });
        await data(s, 'PATCH', route, 200, { action: 'confirm' });
        await get(p, C(attendanceQuery), 404);
        const approved = await data(a, 'PATCH', route, 200, { action: 'approve', relationshipVerified: true });
        same(approved.request.status, 'approved', 'Guardian not approved.');
        return approved.request._id;
    });
    requireSafe(Boolean(request), 'Guardian request missing.');
    const link = await step('Approved parent gets scoped child; foreign membership remains denied', async () => {
        const children = await get(p, O('/my-children'));
        same(children.children.length, 1, 'Unexpected child list.');
        same(children.children[0].studentMembershipId, learner, 'Incorrect linked child.');
        await get(p, childPath(org, outsideStudent) + attendanceQuery, 404);
        const links = await get(a, O('/parent-student-links'));
        const row = exactly(links.links, x => x.studentMembershipId === learner &&
            x.parentMembershipId === guardian, 'Guardian link');
        return id(row._id);
    });
    await step('Parent gains tutor account role only, then independently invited as tutor', async () => {
        const upgrade = await data(p, 'POST', '/auth/roles', 200,
            { role: 'tutor', password: parent.password, adultConfirmed: true });
        requireSafe(upgrade.roles.includes('tutor') && upgrade.roles.includes('parent'),
            'Global role upgrade missing.');
        await get(p, O('/my-teaching-batches'), 403);
        same(await invite(admin, org, parent, undefined, 'tutor'), guardian,
            'Multi-role invitation created another membership ID.');
    });
    async function assign(membership) {
        const result = await data(a, 'PATCH', B(''), 200, { tutorMembershipId: membership });
        same(result.batch.tutorMembershipId, membership, 'Tutor assignment mismatch.');
    }

    const sessions = await step('Create three historical sessions with immutable eligible roster', async () => {
        const ids = [];
        for (const date of dates) {
            const result = await data(a, 'POST', B('/sessions'), 201, { date });
            verifyRoster(result.classSession, learner, 'unmarked');
            same(result.classSession.date, date, 'Session date mismatch.');
            ids.push(id(result.classSession._id));
        }
        await data(a, 'POST', B('/sessions'), 409, { date: dates[0] });
        await data(a, 'POST', B('/sessions'), 400, { date: '2025-02-30' });
        return ids;
    });
    const S = index => B('/sessions/' + sessions[index]);
    const marks = (status, member = learner) => ({ marks: [{ studentMembershipId: member, status }] });
    await step('Unfinalized sessions hidden from learner report; invalid finalization/roster denied', async () => {
        const report = await get(s, ownAttendance);
        same(report.report.records.length, 0, 'Unfinalized attendance leaked.');
        await data(t, 'POST', S(0) + '/finalize', 409, {});
        await data(t, 'PATCH', S(0) + '/attendance', 400, marks('present', outsideStudent));
        await data(s, 'PATCH', S(0) + '/attendance', 403, marks('present'));
    });
    await step('Tutor sees scoped learner name; suspension denies read before restoration', async () => {
        const detail = await get(t, S(0));
        verifyRoster(detail.classSession, learner, 'unmarked');
        same(detail.classSession.roster[0].studentName, 'Integration Learner', 'Scoped learner name missing.');
        const route = O('/members/' + teacher + '/status');
        await data(a, 'PATCH', route, 200, { status: 'suspended' });
        await get(t, S(0), 404);
        await data(a, 'PATCH', route, 200, { status: 'active' });
        await get(t, S(0));
    });
    await step('Guardian tutor cannot mark own linked learner; previous tutor loses access', async () => {
        await assign(guardian);
        await get(t, S(0), 403);
        await data(t, 'PATCH', S(0) + '/attendance', 403, marks('present'));
        await get(p, S(0));
        await data(p, 'PATCH', S(0) + '/attendance', 403, marks('present'));
        verifyRoster((await get(a, S(0))).classSession, learner, 'unmarked');
        await assign(teacher);
    });
    await step('Assigned independent tutor marks and finalizes three sessions', async () => {
        for (const [index, status] of ['present', 'absent', 'excused'].entries()) {
            const marked = await data(t, 'PATCH', S(index) + '/attendance', 200, marks(status));
            verifyRoster(marked.classSession, learner, status);
            const finalized = await data(t, 'POST', S(index) + '/finalize', 200, {});
            same(finalized.classSession.status, 'finalized', 'Session not finalized.');
            verifyRoster(finalized.classSession, learner, status);
        }
    });
    await step('Finalized attendance rejects edits, repeated finalize remains stable', async () => {
        await data(t, 'PATCH', S(0) + '/attendance', 409, marks('absent'));
        const replay = await data(t, 'POST', S(0) + '/finalize', 200, {});
        verifyRoster(replay.classSession, learner, 'present');
        const list = await get(t, B('/sessions?month=' + attendanceMonth));
        same(list.sessions.length, 3, 'Session calendar count mismatch.');
    });
    await step('Student and parent see correct 50% attendance; excused excluded', async () => {
        verifyAttendance((await get(s, ownAttendance)).report, learner, dates);
        verifyAttendance((await get(p, C(attendanceQuery))).report, learner, dates);
        await get(p, childPath(org, outsideStudent) + attendanceQuery, 404);
    });

    const dueAt = new Date(Date.now() + DAY).toISOString();
    const progressMonth = istDay(Date.parse(dueAt)).slice(0, 7);
    const assignment = await step('Create draft assignment; past deadline and unauthorized publication rejected', async () => {
        const input = { title: 'Algebra exercise', instructions: 'Solve the synthetic exercise.',
            maxMarks: 20, dueAt };
        await data(a, 'POST', B('/assignments'), 400,
            { ...input, dueAt: new Date(Date.now() - DAY).toISOString() });
        const result = await data(a, 'POST', B('/assignments'), 201, input);
        same(result.assignment.status, 'draft', 'Assignment not draft.');
        const aid = id(result.assignment._id);
        await get(s, O('/my-assignments/' + aid), 404);
        await data(t, 'POST', B('/assignments/' + aid + '/publish'), 403, {});
        return aid;
    });
    const A = B('/assignments/' + assignment);
    const mine = O('/my-assignments/' + assignment);
    await step('Publish snapshots enrollment; locked draft fields and tenant isolation', async () => {
        const result = await data(a, 'POST', A + '/publish', 200, {});
        same(result.assignment.status, 'published', 'Assignment not published.');
        onlyRoster(result.assignment.studentMembershipIds, learner);
        await data(a, 'PATCH', A, 409, { maxMarks: 40 });
        await get(s, X('/my-assignments/' + assignment), 404);
        const listing = await get(s, O('/my-assignments'));
        same(exactly(listing.assignments, r => r._id === assignment, 'Student assignment').submissionStatus,
            'not_submitted', 'Incorrect initial assignment status.');
    });
    const submission = await step('Withdrawal blocks submissions; restore and submit exactly once', async () => {
        const answer = { answer: 'Synthetic algebra solution: x = 4.' };
        await data(a, 'PATCH', enrollmentRoute, 200, { status: 'withdrawn' });
        await data(s, 'POST', mine + '/submission', 409, answer);
        await data(a, 'PATCH', enrollmentRoute, 200, { status: 'active' });
        await data(s, 'POST', mine + '/submission', 400, { ...answer, marks: 20 });
        const result = await data(s, 'POST', mine + '/submission', 201, answer);
        same(result.submission.status, 'submitted', 'Submission status mismatch.');
        await data(s, 'POST', mine + '/submission', 409, answer);
        return id(result.submission._id);
    });
    const D = A + '/submissions/' + submission;
    const grade = { marks: 18, feedback: 'Synthetic assessment feedback.' };
    await step('Tutor reads scoped submission and answer; learner and guardian reads denied', async () => {
        const list = await get(t, A + '/submissions');
        const row = exactly(list.submissions, x => x._id === submission, 'Submission list');
        checkFields(row, { studentMembershipId: learner, studentName: 'Integration Learner' }, 'Named submission');
        requireSafe(!Object.hasOwn(row, 'answer'), 'Submission list leaked answer.');
        const detail = await get(t, D);
        same(detail.submission.answer, 'Synthetic algebra solution: x = 4.', 'Submission answer mismatch.');
        await get(s, D, 403);
        // Parent has tutor membership now, but is not assigned.
        await get(p, D, 403);
        await get(t, X('/batches/' + batch + '/assignments/' + assignment + '/submissions'), 404);
    });
    await step('Grade limits and guardian assessment conflict enforced without mutation', async () => {
        await data(t, 'PATCH', D + '/grade', 400, { ...grade, marks: 21 });
        await assign(guardian);
        await data(t, 'PATCH', D + '/grade', 403, grade);
        await data(p, 'PATCH', D + '/grade', 403, grade);
        same((await get(a, D)).submission.status, 'submitted', 'Denied grade changed state.');
        await assign(teacher);
    });
    await step('Independent grading publishes correct marks; repeat evaluation rejected', async () => {
        const result = await data(t, 'PATCH', D + '/grade', 200, grade);
        checkFields(result.submission, { status: 'evaluated', marks: 18 }, 'Grade');
        await data(t, 'PATCH', D + '/grade', 409, grade);
        const detail = await get(s, mine);
        checkFields(detail.submission, { status: 'evaluated', marks: 18, feedback: grade.feedback }, 'Student grade');
        verifyProgress((await get(s, ownProgress(progressMonth))).report, learner, assignment, progressMonth);
        verifyProgress((await get(p, parentProgress(progressMonth))).report, learner, assignment, progressMonth);
    });

    const papers = makePapers();
    const exam = await step('Exam draft validates times and overlapping papers; no student visibility', async () => {
        const input = { title: 'Integration assessment', papers };
        await data(a, 'POST', B('/examinations'), 400, {
            ...input, papers: [papers[0], { ...papers[1], startAt: papers[0].startAt }]
        });
        const created = await data(a, 'POST', B('/examinations'), 201, input);
        same(created.examination.status, 'draft', 'Exam is not draft.');
        const eid = id(created.examination._id);
        const list = await get(s, O('/my-examinations'));
        requireSafe(!list.examinations.some(x => x._id === eid), 'Draft exam leaked.');
        return eid;
    });
    const E = B('/examinations/' + exam);
    const ownExam = O('/my-examinations/' + exam + '/result');
    const childExam = C('/examinations/' + exam + '/result');
    const paperIds = await step('Admin schedules exam and snapshots roster; timetable conflict blocked', async () => {
        const result = await data(a, 'POST', E + '/schedule', 200, {});
        same(result.examination.status, 'scheduled', 'Exam not scheduled.');
        onlyRoster(result.examination.studentMembershipIds, learner);
        const conflict = await data(a, 'POST', B('/examinations'), 201,
            { title: 'Overlapping exam', papers });
        await data(a, 'POST', B('/examinations/' + id(conflict.examination._id) + '/schedule'), 409, {});
        await data(a, 'PATCH', E, 409, { title: 'Denied edit' });
        return papers.map(paper => id(exactly(result.examination.papers,
            x => x.subject === paper.subject, 'Scheduled paper')._id));
    });
    const P = index => E + '/papers/' + paperIds[index] + '/marks';
    const score = (status, marks, member = learner) => ({
        marks: [{ studentMembershipId: member, status, marks }]
    });
    await step('Student, guardian and tutor see timetable, not unpublished results', async () => {
        for (const [client, route] of [
            [s, O('/my-examinations')], [p, C('/examinations')],
            [t, O('/my-teaching-batches/' + batch + '/examinations')]
        ]) {
            const view = await get(client, route);
            const row = exactly(view.examinations, x => x._id === exam, 'Exam timetable');
            requireSafe(row.papers.every(x => !Object.hasOwn(x, 'marks')), 'Unpublished marks leaked.');
        }
        await get(s, ownExam, 404);
        await get(p, childExam, 404);
        await get(s, X('/my-examinations/' + exam + '/result'), 404);
    });
    await step('Marks before paper end and premature result publication denied', async () => {
        requireSafe(Date.now() < Date.parse(papers[0].endAt),
            'Early-mark test window elapsed. Stop and rerun in a fresh database.');
        const view = await get(t, P(0));
        const row = exactly(view.records, x => x.studentMembershipId === learner, 'Unmarked exam roster');
        checkFields(row, { status: 'unmarked', marks: null, studentName: 'Integration Learner' }, 'Unmarked exam');
        await data(t, 'PATCH', P(0), 409, score('present', 80));
        await data(a, 'POST', E + '/publish-results', 409, {});
    });
    // Real wall-clock delay: no server clock bypass or database manipulation.
    await (ctx.wait || waitUntil)(Date.parse(papers[1].endAt) + 2000);
    await step('Ended exam still cannot publish incomplete marks', () =>
        data(a, 'POST', E + '/publish-results', 409, {}));
    await step('Exam rejects over-maximum, foreign learner, absent numeric marks and guardian conflict', async () => {
        await data(t, 'PATCH', P(0), 400, score('present', 101));
        await data(t, 'PATCH', P(0), 400, score('present', 80, outsideStudent));
        await data(t, 'PATCH', P(1), 400, score('absent', 1));
        await assign(guardian);
        await data(t, 'PATCH', P(0), 403, score('present', 80));
        await data(p, 'PATCH', P(0), 403, score('present', 80));
        same((await get(a, P(0))).records[0].status, 'unmarked', 'Denied exam mark changed state.');
        await assign(teacher);
    });
    await step('Record present and absent papers, preserve null for absence', async () => {
        const first = await data(t, 'PATCH', P(0), 200, score('present', 80));
        checkFields(exactly(first.records, x => x.studentMembershipId === learner, 'Math mark'),
            { status: 'present', marks: 80 }, 'Math mark');
        await data(a, 'POST', E + '/publish-results', 409, {});
        const second = await data(t, 'PATCH', P(1), 200, score('absent', null));
        checkFields(exactly(second.records, x => x.studentMembershipId === learner, 'Science mark'),
            { status: 'absent', marks: null }, 'Science mark');
        await get(s, ownExam, 404);
    });
    await step('Only admin publishes complete result; replay stable; locked marks', async () => {
        await data(t, 'POST', E + '/publish-results', 403, {});
        const pub = await data(a, 'POST', E + '/publish-results', 200, {});
        same(pub.examination.status, 'results_published', 'Exam not published.');
        checkFields(pub.summary, { paperCount: 2, studentCount: 1, totalMaxMarks: 150 }, 'Publication');
        const again = await data(a, 'POST', E + '/publish-results', 200, {});
        same(again.examination.resultsPublishedAt, pub.examination.resultsPublishedAt,
            'Replay changed publication timestamp.');
        await data(t, 'PATCH', P(0), 409, score('present', 81));
    });
    await step('Student and guardian result totals match 80/150, 53.33%, and absence remains null', async () => {
        verifyResult((await get(s, ownExam)).report, learner, exam);
        verifyResult((await get(p, childExam)).report, learner, exam);
        await get(p, childPath(org, outsideStudent) + '/examinations/' + exam + '/result', 404);
    });
    await step('Historical reports survive withdrawal but not suspended membership', async () => {
        await data(a, 'PATCH', enrollmentRoute, 200, { status: 'withdrawn' });
        verifyAttendance((await get(s, ownAttendance)).report, learner, dates);
        verifyProgress((await get(s, ownProgress(progressMonth))).report, learner, assignment, progressMonth);
        verifyResult((await get(s, ownExam)).report, learner, exam);
        await data(a, 'PATCH', enrollmentRoute, 200, { status: 'active' });
        const memberRoute = O('/members/' + learner + '/status');
        await data(a, 'PATCH', memberRoute, 200, { status: 'suspended' });
        await get(s, ownExam, 404);
        await get(p, childExam, 404);
        await data(a, 'PATCH', memberRoute, 200, { status: 'active' });
        verifyResult((await get(s, ownExam)).report, learner, exam);
    });
    await step('Guardian revocation blocks all three reports and preserves historical assessment conflict', async () => {
        await data(a, 'PATCH', O('/parent-student-links/' + link + '/status'), 200, { status: 'revoked' });
        await get(p, C(attendanceQuery), 404);
        await get(p, parentProgress(progressMonth), 404);
        await get(p, childExam, 404);
        verifyResult((await get(s, ownExam)).report, learner, exam);
        // Revoking guardian read access must not erase the historical conflict.
        const date = new Date(Date.parse(dates[0] + 'T00:00:00.000Z') - DAY)
            .toISOString().slice(0, 10);
        const created = await data(a, 'POST', B('/sessions'), 201, { date });
        const route = B('/sessions/' + id(created.classSession._id));
        await assign(guardian);
        await data(p, 'PATCH', route + '/attendance', 403, marks('present'));
        verifyRoster((await get(a, route)).classSession, learner, 'unmarked');
        await assign(teacher);
    });
}

module.exports = {
    runAcademic, pastDates, istDay, makePapers, waitUntil,
    exactly, onlyRoster, verifyRoster, verifyAttendance, verifyProgress, verifyResult,
    orgPath, batchPath, childPath, checkFields
};
