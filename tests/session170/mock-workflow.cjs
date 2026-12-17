'use strict';

// Synthetic response driver: exercises the entire orchestration and route map.
// A negative call supplies no data because it is not a real authorization test.
// This deliberately does NOT emulate MongoDB, middleware, or HTTP authorization.
const assert = require('node:assert/strict');
const { runAcademic, istDay } = require('./academic.cjs');
const { contractRoute } = require('./contract.cjs');

const oid = n => n.toString(16).padStart(24, '0');
const copy = value => JSON.parse(JSON.stringify(value));

async function replay({ corruptGrade = false } = {}) {
    const [org, outside, learner, outsideStudent, teacher, guardian,
        courseId, foreignCourse, batchId, enrollId, linkId, requestId,
        assignmentId, submissionId, examId, conflictId] =
        Array.from({ length: 16 }, (_, i) => oid(i + 1));
    const sessions = [];
    let course, batch, enrollment, assignment, submission, exam, conflict;
    let paperRecords = [];
    let count = 0;
    let requests = 0;
    let waited = false;
    let denied = 0;

    function payload(method, route, body = {}) {
        const path = route.split('?')[0];
        const query = new URLSearchParams(route.split('?')[1] || '');
        if (path === '/auth/roles') return { roles: ['parent', 'tutor'] };
        const [, , tenant, ...parts] = path.split('/');
        const rel = '/' + parts.join('/');
        const [kind, rid, sub, childId, leaf, paperId, action] = parts;
        if (kind === 'courses') {
            if (method === 'POST') {
                const row = { ...body, organizationId: tenant,
                    _id: tenant === org ? courseId : foreignCourse, status: 'active' };
                if (tenant === org) course = row;
                return { course: row };
            }
            if (method === 'PATCH') { Object.assign(course, body); return { course }; }
            if (method === 'GET') return { courses: [course] };
        }
        if (rel === '/my-teaching-batches') return { batches: [batch] };
        if (kind === 'guardian-requests') {
            return { request: { _id: requestId,
                status: body.action === 'approve' ? 'approved' : body.action === 'confirm' ? 'confirmed' : 'pending' } };
        }
        if (rel === '/my-children') return { children: [{ studentMembershipId: learner }] };
        if (kind === 'parent-student-links') return { links: [
            { _id: linkId, studentMembershipId: learner, parentMembershipId: guardian }
        ] };
        if (kind === 'members') return {};
        const isChild = kind === 'my-children';
        const reportType = isChild ? sub : kind;
        if (['my-attendance', 'attendance'].includes(reportType)) {
            const finalized = sessions.filter(x => x.status === 'finalized');
            return { report: { studentMembershipId: learner, month: query.get('month'),
                records: finalized.map(x => ({ date: x.date, status: x.roster[0].status })),
                summary: { totalSessions: 3, present: 1, absent: 1, late: 0,
                    excused: 1, applicableSessions: 2, attendancePercentage: 50 } } };
        }
        if (['my-academic-progress', 'academic-progress'].includes(reportType)) {
            return { report: { studentMembershipId: learner, month: query.get('month'),
                summary: { totalAssignments: 1, evaluated: 1, completed: 1, notSubmitted: 0,
                    submitted: 0, overdue: 0, marksObtained: submission.marks, evaluatedMaxMarks: 20,
                    completionPercentage: 100, performancePercentage: 90 },
                records: [{ assignmentId, submissionStatus: submission.status,
                    marks: submission.marks, maxMarks: 20 }] } };
        }
        if (['my-examinations', 'examinations'].includes(reportType)) {
            if (!(isChild ? leaf === 'result' : sub === 'result')) {
                return { examinations: exam && exam.status !== 'draft' ? [exam] : [] };
            }
            return { report: { studentMembershipId: learner,
                examination: { ...exam, papers: exam.papers.map((x, i) => ({
                    ...x, status: paperRecords[i].status, marks: paperRecords[i].marks
                })) },
                summary: { paperCount: 2, attended: 1, absent: 1, marksObtained: 80,
                    totalMaxMarks: 150, percentage: 53.33 } } };
        }
        if (kind === 'my-assignments') {
            if (method === 'POST') {
                submission = { _id: submissionId, studentMembershipId: learner,
                    answer: body.answer, status: 'submitted', studentName: 'Integration Learner' };
                return { submission };
            }
            if (rid) return { assignment, submission };
            return { assignments: [{ ...assignment, submissionStatus: submission?.status ?? 'not_submitted' }] };
        }
        if (kind === 'my-teaching-batches' && sub === 'examinations') {
            return { examinations: [exam] };
        }
        if (kind !== 'batches') throw new Error('Unhandled synthetic positive route.');
        if (!rid) {
            batch = { ...body, _id: batchId, organizationId: org, activeEnrollmentCount: 0 };
            return { batch };
        }
        if (!sub) {
            if (method === 'PATCH') Object.assign(batch, body);
            return { batch };
        }
        if (sub === 'enrollments') {
            if (method === 'POST') {
                enrollment = { _id: enrollId, studentMembershipId: learner, status: 'active' };
            } else {
                enrollment.status = body.status;
            }
            batch.activeEnrollmentCount = enrollment.status === 'active' ? 1 : 0;
            return { enrollment };
        }
        if (sub === 'sessions') {
            if (!childId && method === 'POST') {
                const row = { _id: oid(30 + sessions.length), date: body.date, status: 'open',
                    roster: [{ studentMembershipId: learner, status: 'unmarked',
                        studentName: 'Integration Learner' }] };
                sessions.push(row);
                return { classSession: row };
            }
            if (!childId) return { sessions };
            const row = sessions.find(x => x._id === childId);
            if (leaf === 'attendance') row.roster[0].status = body.marks[0].status;
            if (leaf === 'finalize') row.status = 'finalized';
            return { classSession: row };
        }
        if (sub === 'assignments') {
            if (!childId) {
                assignment = { ...body, _id: assignmentId, status: 'draft' };
                return { assignment };
            }
            if (leaf === 'publish') {
                assignment.status = 'published';
                assignment.studentMembershipIds = [learner];
                return { assignment };
            }
            if (leaf === 'submissions') {
                if (!paperId) {
                    const { answer, ...listRow } = submission;
                    return { submissions: [listRow] };
                }
                if (action === 'grade') {
                    Object.assign(submission, body, { status: 'evaluated' });
                    if (corruptGrade) submission.marks = 19;
                }
                return { submission };
            }
        }
        if (sub === 'examinations') {
            if (!childId) {
                const row = { ...body, _id: exam ? conflictId : examId, status: 'draft',
                    papers: body.papers.map((x, i) => ({ ...x, _id: oid(40 + i) })) };
                if (exam) conflict = row;
                else exam = row;
                return { examination: row };
            }
            if (leaf === 'schedule') {
                const row = childId === examId ? exam : conflict;
                row.status = 'scheduled';
                row.studentMembershipIds = [learner];
                paperRecords = row.papers.map(() => ({ studentMembershipId: learner,
                    status: 'unmarked', marks: null, studentName: 'Integration Learner' }));
                return { examination: row };
            }
            if (leaf === 'papers' && action === 'marks') {
                const index = exam.papers.findIndex(x => x._id === paperId);
                if (method === 'PATCH') Object.assign(paperRecords[index], body.marks[0]);
                return { records: [paperRecords[index]] };
            }
            if (leaf === 'publish-results') {
                exam.status = 'results_published';
                exam.resultsPublishedAt = '2026-12-16T12:00:00.000Z';
                return { examination: exam, summary: { paperCount: 2, studentCount: 1, totalMaxMarks: 150 } };
            }
        }
        throw new Error('Unhandled synthetic positive route.');
    }

    function client() {
        return {
            async request(method, route, expected, body) {
                requests++;
                assert.ok(contractRoute(method, route), 'Archived route mismatch: ' + method + ' ' + route);
                if (expected >= 400) {
                    denied++;
                    return { data: undefined };
                }
                return { data: copy(payload(method, route, body)) };
            }
        };
    }
    const context = {
        org, outside, learner, outsideStudent, teacher, guardian,
        tutor: { client: client() }, admin: { client: client() },
        student: { client: client() }, parent: { client: client(), password: 'synthetic' },
        invite: async () => guardian,
        step: async (_label, fn) => {
            const value = await fn();
            count++;
            return value;
        },
        wait: async target => {
            assert.ok(Number.isFinite(target) && target > Date.now());
            waited = true;
        }
    };
    await runAcademic(context);
    assert.equal(count, 35);
    assert.ok(waited);
    assert.ok(requests > 100);
    assert.ok(denied > 30);
    assert.equal(exam.status, 'results_published');
    assert.equal(paperRecords[1].marks, null);
    assert.equal(batch.activeEnrollmentCount, 1);
    assert.equal(istDay(Date.parse(assignment.dueAt)).length, 10);
    return { groups: count, requests, denied };
}

module.exports = { replay };
