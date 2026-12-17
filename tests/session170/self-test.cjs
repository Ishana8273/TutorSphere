'use strict';

const assert = require('node:assert/strict');
const {
    pastDates, istDay, makePapers, waitUntil, exactly, onlyRoster,
    verifyRoster, verifyAttendance, verifyProgress, verifyResult,
    orgPath, batchPath, childPath
} = require('./academic.cjs');
const {
    databaseName, checkRoles, safeFailure, isolatedEnvironment
} = require('./isolation.cjs');
const { Client } = require('./http-client.cjs');
const { contractRoute } = require('./contract.cjs');
const { replay } = require('./mock-workflow.cjs');

const learner = '1'.repeat(24);
const other = '2'.repeat(24);
const assignment = '3'.repeat(24);
const exam = '4'.repeat(24);
const dates = ['2026-12-10', '2026-12-11', '2026-12-12'];
const month = '2026-12';

const attendance = () => ({
    studentMembershipId: learner,
    month,
    summary: {
        totalSessions: 3, present: 1, absent: 1, late: 0,
        excused: 1, applicableSessions: 2, attendancePercentage: 50
    },
    records: dates.map((date, i) => ({
        date, status: ['present', 'absent', 'excused'][i]
    }))
});
const progress = () => ({
    studentMembershipId: learner,
    month,
    summary: {
        totalAssignments: 1, evaluated: 1, completed: 1,
        notSubmitted: 0, submitted: 0, overdue: 0,
        marksObtained: 18, evaluatedMaxMarks: 20,
        completionPercentage: 100, performancePercentage: 90
    },
    records: [{ assignmentId: assignment, submissionStatus: 'evaluated',
        marks: 18, maxMarks: 20 }]
});
const result = () => ({
    studentMembershipId: learner,
    examination: {
        _id: exam, status: 'results_published',
        papers: [
            { subject: 'Mathematics', status: 'present', marks: 80, maxMarks: 100 },
            { subject: 'Science', status: 'absent', marks: null, maxMarks: 50 }
        ]
    },
    summary: {
        paperCount: 2, attended: 1, absent: 1,
        marksObtained: 80, totalMaxMarks: 150, percentage: 53.33
    }
});

async function mockedFetch(handler, fn) {
    const original = global.fetch;
    try {
        global.fetch = handler;
        await fn();
    } finally {
        global.fetch = original;
    }
}

async function selfTest() {
    let passed = 0;
    const tests = [
        ['Calendar uses IST at UTC day boundary', () =>
            assert.equal(istDay(Date.parse('2026-12-31T19:00:00Z')), '2027-01-01')],
        ['Three historical dates within one calendar month', () =>
            assert.deepEqual(pastDates(Date.parse('2026-12-16T09:00:00Z')),
                ['2026-12-13', '2026-12-14', '2026-12-15'])],
        ['Month boundary selects previous complete month days', () =>
            assert.deepEqual(pastDates(Date.parse('2026-12-02T09:00:00Z')),
                ['2026-11-28', '2026-11-29', '2026-11-30'])],
        ['Year boundary selects valid December dates', () =>
            assert.deepEqual(pastDates(Date.parse('2027-01-01T09:00:00Z')),
                ['2026-12-29', '2026-12-30', '2026-12-31'])],
        ['Leap year dates remain valid', () =>
            assert.deepEqual(pastDates(Date.parse('2028-03-02T09:00:00Z')),
                ['2028-02-27', '2028-02-28', '2028-02-29'])],
        ['Exam schedule is future, canonical ISO, and nonoverlapping', () => {
            const now = Date.parse('2026-12-16T09:00:00Z');
            const [a, b] = makePapers(now);
            assert.ok(Date.parse(a.startAt) > now);
            assert.ok(Date.parse(a.endAt) > Date.parse(a.startAt));
            assert.ok(Date.parse(b.startAt) > Date.parse(a.endAt));
            assert.ok(Date.parse(b.endAt) > Date.parse(b.startAt));
            assert.equal(new Date(a.startAt).toISOString(), a.startAt);
            assert.equal(a.maxMarks + b.maxMarks, 150);
        }],
        ['Wait uses real-delay interface and stops at target in synthetic clock test', async () => {
            let clock = 1000;
            const delays = [];
            await waitUntil(32000, {
                clock: () => clock,
                pause: async ms => { delays.push(ms); clock += ms; },
                log: () => {}
            });
            assert.deepEqual(delays, [15000, 15000, 1000]);
            assert.equal(clock, 32000);
        }],
        ['Excessive wait is rejected rather than blocking indefinitely', async () =>
            assert.rejects(waitUntil(180001, { clock: () => 0, pause: async () => {}, log: () => {} }))],
        ['Frozen wall clock wait is bounded', async () =>
            assert.rejects(waitUntil(15000, { clock: () => 0, pause: async () => {}, log: () => {} }))],
        ['Exact match rejects extra, missing and duplicate rows', () => {
            assert.equal(exactly([{ id: 1 }], x => x.id === 1, 'Row').id, 1);
            assert.throws(() => exactly([], () => true, 'Row'));
            assert.throws(() => exactly([1, 1], () => true, 'Row'));
        }],
        ['Immutable roster rejects foreign learner and extra member', () => {
            onlyRoster([learner], learner);
            assert.throws(() => onlyRoster([other], learner));
            assert.throws(() => onlyRoster([learner, other], learner));
        }],
        ['Attendance roster state and identity checked', () => {
            verifyRoster({ roster: [{ studentMembershipId: learner, status: 'unmarked' }] }, learner, 'unmarked');
            assert.throws(() => verifyRoster({ roster: [{ studentMembershipId: learner, status: 'absent' }] },
                learner, 'unmarked'));
        }],
        ['Attendance report verifies 50 percent, excused excluded', () =>
            verifyAttendance(attendance(), learner, dates)],
        ['Incorrect attendance denominator or foreign identity fails', () => {
            const a = attendance();
            a.summary.applicableSessions = 3;
            assert.throws(() => verifyAttendance(a, learner, dates));
            const b = attendance();
            b.studentMembershipId = other;
            assert.throws(() => verifyAttendance(b, learner, dates));
        }],
        ['Attendance duplicate date and missing record rejected', () => {
            const a = attendance();
            a.records[2].date = a.records[0].date;
            assert.throws(() => verifyAttendance(a, learner, dates));
        }],
        ['Assignment progress requires 18/20, 90 percent', () =>
            verifyProgress(progress(), learner, assignment, month)],
        ['Assignment progress rejects changed mark and wrong assignment', () => {
            const a = progress();
            a.records[0].marks = 19;
            assert.throws(() => verifyProgress(a, learner, assignment, month));
            assert.throws(() => verifyProgress(progress(), learner, other, month));
        }],
        ['Published results require 80/150 and 53.33 percent', () =>
            verifyResult(result(), learner, exam)],
        ['Absent zero is not equivalent to absent null', () => {
            const r = result();
            r.examination.papers[1].marks = 0;
            assert.throws(() => verifyResult(r, learner, exam));
        }],
        ['Wrong report percentage, duplicate subject, or foreign learner rejected', () => {
            const r = result();
            r.summary.percentage = 80;
            assert.throws(() => verifyResult(r, learner, exam));
            const duplicate = result();
            duplicate.examination.papers[1].subject = 'Mathematics';
            assert.throws(() => verifyResult(duplicate, learner, exam));
            assert.throws(() => verifyResult(result(), other, exam));
        }],
        ['Student result must not include staff marking or roster fields', () => {
            const r = result();
            r.examination.papers[0].markedBy = other;
            assert.throws(() => verifyResult(r, learner, exam));
        }],
        ['Routes bind organization, batch, and child independently', () => {
            assert.equal(batchPath(learner, other), '/organizations/' + learner + '/batches/' + other);
            assert.equal(childPath(other, learner), '/organizations/' + other + '/my-children/' + learner);
            assert.throws(() => orgPath('../../auth'));
        }],
        ['Archived route map accepts academic endpoints and rejects method/scope typos', () => {
            assert.ok(contractRoute('GET', childPath(other, learner) + '/attendance?month=' + month));
            assert.ok(contractRoute('PATCH', batchPath(learner, other) + '/examinations/' + exam +
                '/papers/' + assignment + '/marks'));
            assert.ok(contractRoute('POST', '/auth/register'));
            assert.ok(contractRoute('POST', '/organizations'));
            assert.equal(contractRoute('DELETE', batchPath(learner, other)), false);
            assert.equal(contractRoute('POST', '/organizations/invalid/courses'), false);
            assert.equal(contractRoute('GET', '/organizations/' + learner + '/my-child'), false);
        }],
        ['Production or ambiguous database URI fails closed', () => {
            assert.throws(() => databaseName('mongodb://example.invalid/tutorsphere'));
            assert.throws(() => databaseName('mongodb://example.invalid/'));
            assert.throws(() => databaseName('mongodb://example.invalid/tutorsphere_test_170?dbName=main'));
            assert.equal(databaseName('mongodb://example.invalid/tutorsphere_test_170'), 'tutorsphere_test_170');
        }],
        ['Restricted database role is mandatory', () => {
            const authInfo = { authenticatedUserRoles: [{ role: 'readWrite', db: 'tutorsphere_test_170' }] };
            checkRoles({ authInfo }, 'tutorsphere_test_170');
            assert.throws(() => checkRoles({ authInfo }, 'tutorsphere_test_other'));
            assert.throws(() => checkRoles({ authInfo: { authenticatedUserRoles: [
                { role: 'readWriteAnyDatabase', db: 'admin' }
            ] } }, 'tutorsphere_test_170'));
        }],
        ['Isolated child gets fresh unrelated secrets and fixed port', () => {
            const uri = 'mongodb://example.invalid/tutorsphere_test_170';
            const env = isolatedEnvironment(uri, {});
            assert.equal(env.MONGODB_URI, uri);
            assert.equal(env.PORT, '5099');
            assert.notEqual(env.ACCESS_TOKEN_SECRET, env.REFRESH_TOKEN_SECRET);
            assert.notEqual(env.ACCESS_TOKEN_SECRET, isolatedEnvironment(uri, {}).ACCESS_TOKEN_SECRET);
        }],
        ['DNS diagnostics expose known code without raw secret message', () => {
            const err = Object.assign(new Error('mongodb://private-secret@example.invalid'), { code: 'ENOTFOUND' });
            const safe = safeFailure(err, 'MongoDB connection').message;
            assert.ok(safe.includes('ENOTFOUND'));
            assert.ok(!safe.includes('private-secret'));
            const unknown = safeFailure({ name: 'private-secret', code: 'private-secret' }, 'MongoDB connection');
            assert.ok(!unknown.message.includes('private-secret'));
        }],
        ['HTTP contract blocks unknown route before fetch', async () => {
            let called = false;
            await mockedFetch(async () => { called = true; },
                () => assert.rejects(new Client().request('DELETE', '/organizations', 200)));
            assert.equal(called, false);
        }],
        ['HTTP client verifies exact status and no-store response', async () => {
            await mockedFetch(async (url, opts) => {
                assert.equal(url, 'http://127.0.0.1:5099/api/v1' + orgPath(learner, '/courses'));
                assert.equal(opts.redirect, 'error');
                assert.equal(opts.headers.Origin, 'http://localhost:5173');
                return new Response(JSON.stringify({ success: true, data: { courses: [] } }), {
                    status: 200, headers: { 'Cache-Control': 'no-store' }
                });
            }, async () => new Client().request('GET', orgPath(learner, '/courses'), 200, undefined, { noStore: true }));
        }],
        ['Unexpected status is a hard failure and does not expose response body', async () => {
            await mockedFetch(async () => new Response('private-test-body', { status: 500 }),
                () => assert.rejects(new Client().request('GET', orgPath(learner, '/courses'), 200),
                    err => err.message === 'Expected HTTP 200, received 500.'));
        }],
        ['Sensitive successful response without no-store is rejected', async () => {
            await mockedFetch(async () => new Response(JSON.stringify({ success: true }), { status: 200 }),
                () => assert.rejects(new Client().request('GET', orgPath(learner, '/courses'),
                    200, undefined, { noStore: true }), /Cache-Control/));
        }],
        ['Full academic orchestration traverses 35 groups using synthetic response driver', async () => {
            const r = await replay();
            assert.equal(r.groups, 35);
            console.log('  Synthetic path: ' + r.requests + ' calls, ' + r.denied +
                ' negative-case requests (not live authorization evidence).');
        }],
        ['Orchestration stops immediately on synthetic grade corruption', async () =>
            assert.rejects(replay({ corruptGrade: true }), /marks mismatch/)],
        ['Credential disclosure in response fails closed', async () => {
            await mockedFetch(async () => new Response(JSON.stringify({
                success: true, data: { refreshToken: 'synthetic-secret' }
            }), { status: 200 }), () =>
                assert.rejects(new Client().request('GET', orgPath(learner, '/courses'), 200),
                    /private credential/));
        }]
    ];

    for (const [label, fn] of tests) {
        await fn();
        console.log('PASS ' + label);
        passed++;
    }
    console.log(passed + ' academic runner self-tests passed (no MongoDB, SMTP or live backend).');
}

module.exports = { selfTest };
