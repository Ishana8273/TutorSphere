'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { Client } = require('./http-client.cjs');
const { requireSafe } = require('./isolation.cjs');

const id = value => {
    requireSafe(typeof value === 'string' && /^[a-f0-9]{24}$/i.test(value), 'Missing returned ID.');
    return value;
};

async function runNotifications(ctx) {
    const { org, outside, learner, teacher, guardian, admin, tutor, student,
        parent, other, step } = ctx;
    const a = admin.client, t = tutor.client, s = student.client, p = parent.client, u = other.client;
    const O = path => '/organizations/' + org + path;
    const X = path => '/organizations/' + outside + path;
    const N = (role, path = '') => O('/notifications' + path + '?role=' + role);
    async function req(client, method, path, status = 200, body) {
        return (await client.request(method, path, status, body, {
            noStore: status < 400 && path.includes('/notifications')
        })).data;
    }
    const get = (client, path, status = 200) => req(client, 'GET', path, status);
    const post = (client, path, body, status = 201) => req(client, 'POST', path, status, body);
    const patch = (client, path, body, status = 200) => req(client, 'PATCH', path, status, body);

    async function feed(client, role, expectedKinds) {
        const result = await get(client, N(role));
        assert.equal(result.limited, false);
        assert.equal(result.hasMore, false);
        assert.equal(result.windowDays, 30);
        assert.equal(new Set(result.notifications.map(row => row.key)).size, result.notifications.length);
        assert.equal(result.unreadCount, result.notifications.filter(row => !row.readAt).length);
        if (expectedKinds) assert.deepEqual(result.notifications.map(row => row.kind).sort(), [...expectedKinds].sort());
        for (const row of result.notifications) {
            assert.match(row.key, /^[a-f0-9]{64}$/);
            assert.deepEqual(Object.keys(row).sort(),
                ['key', 'kind', 'category', 'title', 'body', 'createdAt', 'readAt'].sort());
        }
        return result;
    }
    const defaults = { assignments: true, attendance: true, examinations: true, announcements: true, reminders: true };
    const studentKinds = [];
    const parentKinds = [];
    const tutorKinds = [];

    const batch = await step('Create notification fixture and enforce independent active roles', async () => {
        const course = await post(a, O('/courses'), {
            name: 'Notification course', code: 'NOT172', description: 'Synthetic notices'
        });
        const created = await post(a, O('/batches'), {
            name: 'Notification batch', code: 'NOT-B', courseId: id(course.course._id),
            tutorMembershipId: teacher, capacity: 2,
            days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'],
            startTime: '09:00', endTime: '10:00'
        });
        const batch = id(created.batch._id);
        await post(a, O('/batches/' + batch + '/enrollments'), { studentMembershipId: learner });
        for (const [client, role] of [[a, 'admin'], [t, 'tutor'], [s, 'student'], [p, 'parent'], [u, 'student']]) {
            await feed(client, role, []);
        }
        await get(new Client(), N('student'), 401);
        await get(s, N('admin'), 403);
        await get(t, N('admin'), 403);
        await get(a, X('/notifications?role=admin'), 404);
        await get(s, N('student') + '&membershipId=' + guardian, 400);
        return batch;
    });
    const B = path => O('/batches/' + batch + path);

    const assignment = await step('Drafts do not notify and published roster creates one event and a due reminder', async () => {
        const created = await post(a, B('/assignments'), {
            title: 'Synthetic private assignment', instructions: 'Private synthetic instructions',
            maxMarks: 20, dueAt: new Date(Date.now() + 3600000).toISOString()
        });
        const assignment = id(created.assignment._id);
        await feed(s, 'student', []);
        await feed(p, 'parent', []);
        await post(t, B('/assignments/' + assignment + '/publish'), {}, 403);
        await post(a, B('/assignments/' + assignment + '/publish'), {}, 200);
        await post(a, B('/assignments/' + assignment + '/publish'), {}, 200);
        studentKinds.push('assignment_published', 'assignment_due');
        const result = await feed(s, 'student', studentKinds);
        assert(!JSON.stringify(result).includes('Private synthetic instructions'));
        await feed(u, 'student', []);
        await feed(p, 'parent', []);
        return assignment;
    });

    await step('Mark read is idempotent and forged or other-member keys are denied', async () => {
        const before = await feed(s, 'student', studentKinds);
        const key = before.notifications.find(row => row.kind === 'assignment_published').key;
        await patch(p, N('parent', '/read'), { keys: [key] }, 404);
        await patch(s, N('student', '/read'), { keys: ['0'.repeat(64)] }, 404);
        await patch(s, N('student', '/read'), { keys: [key, key] }, 400);
        assert.equal((await patch(s, N('student', '/read'), { keys: [key] })).marked, 1);
        assert.equal((await patch(s, N('student', '/read'), { keys: [key] })).marked, 0);
        const after = await feed(s, 'student', studentKinds);
        assert.equal(after.unreadCount, 1);
        const unread = await get(s, N('student') + '&unread=true');
        assert.deepEqual(unread.notifications.map(row => row.kind), ['assignment_due']);
        assert.equal((await patch(s, N('student', '/read-all'), {})).marked, 1);
        assert.equal((await feed(s, 'student', studentKinds)).unreadCount, 0);
    });

    const link = await step('Guardian event and academic visibility require independent confirmation and approval', async () => {
        const request = await post(p, O('/guardian-requests'), {
            studentMembershipId: learner, relationship: 'parent'
        });
        const decision = O('/guardian-requests/' + id(request.request._id) + '/decision');
        studentKinds.push('guardian_request');
        await feed(s, 'student', studentKinds);
        await patch(a, decision, { action: 'approve', relationshipVerified: true }, 409);
        await patch(s, decision, { action: 'confirm' });
        await feed(a, 'admin', ['guardian_request']);
        parentKinds.push('guardian_request');
        await feed(p, 'parent', parentKinds);
        await patch(a, decision, { action: 'approve', relationshipVerified: true });
        studentKinds.splice(studentKinds.indexOf('guardian_request'), 1, 'guardian_decision');
        parentKinds.splice(0, 1, 'guardian_decision', 'assignment_published');
        await feed(s, 'student', studentKinds);
        await feed(p, 'parent', parentKinds);
        await feed(a, 'admin', []);
        const links = await get(a, O('/parent-student-links'));
        return id(links.links.find(row => row.studentMembershipId === learner &&
            row.parentMembershipId === guardian)._id);
    });

    await step('Submission removes deadline alert; tutor and grade events stay role scoped', async () => {
        const answer = await post(s, O('/my-assignments/' + assignment + '/submission'), { answer: 'Sensitive synthetic answer' });
        studentKinds.splice(studentKinds.indexOf('assignment_due'), 1);
        tutorKinds.push('submission_received');
        await feed(s, 'student', studentKinds);
        await feed(t, 'tutor', tutorKinds);
        const submission = B('/assignments/' + assignment + '/submissions/' + id(answer.submission._id));
        await patch(t, submission + '/grade', { marks: 21, feedback: 'Invalid' }, 400);
        await feed(s, 'student', studentKinds);
        await patch(t, submission + '/grade', { marks: 18, feedback: 'Sensitive synthetic feedback' });
        tutorKinds.pop();
        studentKinds.push('assignment_evaluated');
        parentKinds.push('assignment_evaluated');
        await feed(t, 'tutor', tutorKinds);
        const result = await feed(p, 'parent', parentKinds);
        assert(!JSON.stringify(result).includes('Sensitive synthetic'));
        await feed(s, 'student', studentKinds);
        await feed(u, 'student', []);
    });

    await step('Attendance finalization produces exactly one event after committed change', async () => {
        const yesterday = new Date(Date.now() + 19800000 - 86400000).toISOString().slice(0, 10);
        const created = await post(a, B('/sessions'), { date: yesterday });
        const route = B('/sessions/' + id(created.classSession._id));
        await post(t, route + '/finalize', {}, 409);
        await feed(s, 'student', studentKinds);
        await patch(t, route + '/attendance', { marks: [{ studentMembershipId: learner, status: 'present' }] });
        await post(t, route + '/finalize', {}, 200);
        await post(t, route + '/finalize', {}, 200);
        studentKinds.push('attendance_finalized');
        parentKinds.push('attendance_finalized');
        await feed(s, 'student', studentKinds);
        await feed(p, 'parent', parentKinds);
    });

    await step('Exam scheduling and real result publication do not expose drafts or marks', async () => {
        const now = Date.now();
        const startAt = new Date(now + 90000).toISOString(), endAt = new Date(now + 100000).toISOString();
        const created = await post(a, B('/examinations'), {
            title: 'Synthetic examination', papers: [{ subject: 'Math', startAt, endAt, maxMarks: 100 }]
        });
        const route = B('/examinations/' + id(created.examination._id));
        await feed(s, 'student', studentKinds);
        const schedule = await post(a, route + '/schedule', {}, 200);
        await post(a, route + '/publish-results', {}, 409);
        studentKinds.push('examination_scheduled');
        parentKinds.push('examination_scheduled');
        tutorKinds.push('examination_scheduled');
        await feed(s, 'student', studentKinds);
        await feed(p, 'parent', parentKinds);
        await feed(t, 'tutor', tutorKinds);
        const target = Date.parse(endAt) + 1000;
        let remaining = target - Date.now();
        requireSafe(remaining <= 110000, 'Exam wait exceeds safety bound.');
        for (let budget = 110000; remaining > 0; remaining = target - Date.now()) {
            const wait = Math.min(remaining, 15000, budget);
            requireSafe(wait > 0, 'Exam wait exhausted.');
            console.log('Waiting for real exam end (' + Math.ceil(remaining / 1000) + 's).');
            await new Promise(resolve => setTimeout(resolve, wait));
            budget -= wait;
        }
        await patch(t, route + '/papers/' + id(schedule.examination.papers[0]._id) + '/marks', {
            marks: [{ studentMembershipId: learner, status: 'present', marks: 88 }]
        });
        await feed(s, 'student', studentKinds);
        await post(a, route + '/publish-results', {}, 200);
        await post(a, route + '/publish-results', {}, 200);
        studentKinds.push('results_published');
        parentKinds.push('results_published');
        tutorKinds.push('results_published');
        await feed(s, 'student', studentKinds);
        await feed(p, 'parent', parentKinds);
        await feed(t, 'tutor', tutorKinds);
    });

    await step('Announcement authorization, idempotency, current audience and cross-tenant isolation', async () => {
        const input = { requestId: crypto.randomUUID(), batchId: batch,
            audienceRoles: ['student', 'parent'], title: 'Synthetic batch notice', body: 'Class schedule reminder.' };
        await post(s, N('student', '/announcements'), input, 403);
        await post(t, N('tutor', '/announcements'), { ...input, batchId: null }, 403);
        await post(t, N('tutor', '/announcements'), { ...input, audienceRoles: ['admin'] }, 403);
        await post(t, N('tutor', '/announcements'), { ...input, organizationId: outside }, 400);
        const announced = await post(t, N('tutor', '/announcements'), input);
        const aid = id(announced.announcement._id);
        assert.equal((await post(t, N('tutor', '/announcements'), input, 200)).announcement._id, aid);
        await post(t, N('tutor', '/announcements'), { ...input, body: 'Changed' }, 409);
        studentKinds.push('announcement');
        parentKinds.push('announcement');
        await feed(s, 'student', studentKinds);
        await feed(p, 'parent', parentKinds);
        await feed(u, 'student', []);
        const external = await get(s, X('/notifications?role=student'));
        assert.equal(external.notifications.length, 0);
        const managed = await get(t, N('tutor', '/announcements'));
        assert.deepEqual(managed.announcements.map(row => row._id), [aid]);
        await get(s, N('student', '/announcements'), 403);
        await patch(t, N('tutor', '/announcements/' + aid + '/archive'), {});
        studentKinds.pop();
        parentKinds.pop();
        await feed(s, 'student', studentKinds);
        await feed(p, 'parent', parentKinds);
    });

    await step('Admin can target organization role, preferences are personal and connection updates mandatory', async () => {
        const notice = await post(a, N('admin', '/announcements'), {
            requestId: crypto.randomUUID(), batchId: null, audienceRoles: ['student'],
            title: 'Whole student community', body: 'Synthetic announcement'
        });
        studentKinds.push('announcement');
        await feed(s, 'student', studentKinds);
        await feed(u, 'student', ['announcement']);
        await feed(p, 'parent', parentKinds);
        await patch(s, N('student', '/preferences'), { ...defaults, connections: false }, 400);
        await patch(s, N('student', '/preferences'), { ...defaults, assignments: false });
        await feed(s, 'student', studentKinds.filter(kind => !kind.startsWith('assignment_')));
        await feed(p, 'parent', parentKinds);
        await patch(s, N('student', '/preferences'), defaults);
        await feed(s, 'student', studentKinds);
        await patch(a, N('admin', '/announcements/' + id(notice.announcement._id) + '/archive'), {});
        studentKinds.pop();
        await feed(u, 'student', []);
    });

    await step('Suspension and revocation remove protected events; learner retains own history', async () => {
        const memberRoute = O('/members/' + learner + '/status');
        await patch(a, memberRoute, { status: 'suspended' });
        await get(s, N('student'), 404);
        const parentVisible = await feed(p, 'parent', ['guardian_decision']);
        assert.equal(parentVisible.notifications.length, 1);
        await patch(a, memberRoute, { status: 'active' });
        await feed(p, 'parent', parentKinds);
        await patch(a, O('/parent-student-links/' + link + '/status'), { status: 'revoked' });
        await feed(p, 'parent', ['guardian_decision', 'guardian_revoked']);
        studentKinds.push('guardian_revoked');
        await feed(s, 'student', studentKinds);
        const oldKey = (await feed(s, 'student')).notifications.find(row => row.kind === 'results_published').key;
        await patch(p, N('parent', '/read'), { keys: [oldKey] }, 404);
    });
}
module.exports = { runNotifications };
