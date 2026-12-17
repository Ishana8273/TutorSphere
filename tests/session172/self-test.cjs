'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createService, eventKey, buildFeed, DEFAULTS } = require('../../server/services/notificationFeed');
const { contractRoute } = require('./contract.cjs');
const { databaseName, checkRoles } = require('./isolation.cjs');
const { patchApp, patchRoutes, patchServer } = require('../../install/session172-install.cjs');

const oid = n => n.toString(16).padStart(24, '0');
const org = oid(1), outside = oid(2), learner = oid(3), parent = oid(4),
    teacher = oid(5), admin = oid(6), other = oid(7),
    studentUser = oid(8), parentUser = oid(9), tutorUser = oid(10), adminUser = oid(11),
    otherUser = oid(12), batch = oid(13), foreignBatch = oid(14), assignment = oid(15);
const tx = {};
const now = Date.parse('2026-12-17T12:00:00Z');
const recent = new Date(now - 1000);
const future = new Date(now + 3600000);
const scope = (membershipId, role, organizationId = org) => ({ organizationId, membershipId, role });
const clone = value => structuredClone(value);
const scalar = (a, b) => a instanceof Date || b instanceof Date
    ? new Date(a).getTime() === new Date(b).getTime() : String(a) === String(b);

function matches(row, filter) {
    return Object.entries(filter).every(([key, wanted]) => {
        if (key === '$or') return wanted.some(item => matches(row, item));
        const actual = key.includes('.') ? row[key.split('.')[0]]?.map(item => item[key.split('.')[1]]) : row[key];
        const values = Array.isArray(actual) ? actual : [actual];
        if (wanted && typeof wanted === 'object' && !(wanted instanceof Date)) {
            return Object.entries(wanted).every(([op, expected]) => {
                if (op === '$in') return values.some(value => expected.some(item => scalar(value, item)));
                if (op === '$exists') return (actual !== undefined) === expected;
                if (op === '$type') return expected === 'date' && actual instanceof Date;
                if (op === '$gte') return actual >= expected;
                if (op === '$lte') return actual <= expected;
                if (op === '$gt') return actual > expected;
                throw Error('Unhandled mock query operator ' + op);
            });
        }
        return values.some(value => scalar(value, wanted));
    });
}

function fixture() {
    const tables = {
        Organization: [{ _id: org, status: 'active' }, { _id: outside, status: 'active' }],
        Membership: [
            { _id: learner, userId: studentUser, organizationId: org, roles: ['student'], status: 'active' },
            { _id: parent, userId: parentUser, organizationId: org, roles: ['parent'], status: 'active' },
            { _id: teacher, userId: tutorUser, organizationId: org, roles: ['tutor'], status: 'active' },
            { _id: admin, userId: adminUser, organizationId: org, roles: ['admin'], status: 'active' },
            { _id: other, userId: otherUser, organizationId: org, roles: ['student'], status: 'active' }
        ],
        User: [
            [studentUser, 'student'], [parentUser, 'parent'], [tutorUser, 'tutor'],
            [adminUser, 'tutor'], [otherUser, 'student']
        ].map(([_id, role]) => ({ _id, roles: [role], authVersion: 1,
            accountStatus: 'active', emailVerifiedAt: recent })),
        ParentStudentLink: [{ _id: oid(16), organizationId: org, parentMembershipId: parent,
            studentMembershipId: learner, status: 'active', updatedAt: recent }],
        Enrollment: [{ _id: oid(17), organizationId: org, batchId: batch,
            studentMembershipId: learner, status: 'active' }],
        Batch: [{ _id: batch, organizationId: org, tutorMembershipId: teacher, status: 'active' },
            { _id: foreignBatch, organizationId: outside, tutorMembershipId: teacher, status: 'active' }],
        Assignment: [{ _id: assignment, organizationId: org, batchId: batch,
            studentMembershipIds: [learner], status: 'published',
            publishedAt: recent, dueAt: future, title: 'PRIVATE TITLE', instructions: 'SECRET ANSWER' },
            { _id: oid(18), organizationId: outside, batchId: foreignBatch,
                studentMembershipIds: [learner], status: 'published', publishedAt: recent, dueAt: future },
            { _id: oid(19), organizationId: org, batchId: batch,
                studentMembershipIds: [learner], status: 'draft', publishedAt: recent, dueAt: future }],
        Submission: [],
        ClassSession: [{ _id: oid(20), organizationId: org, roster: [
            { studentMembershipId: learner, status: 'present' }
        ], status: 'finalized', finalizedAt: recent }],
        Examination: [{ _id: oid(21), organizationId: org, batchId: batch,
            studentMembershipIds: [learner], status: 'scheduled', scheduledAt: recent,
            resultsPublishedAt: recent, privateMarks: 88 }],
        GuardianRequest: [],
        Announcement: [],
        Notification: [],
        NotificationPreference: []
    };
    const queries = [];
    let sequence = 1000;
    const models = {};
    for (const [name, table] of Object.entries(tables)) {
        function read(filter, one) {
            const trace = { name, filter, session: null };
            queries.push(trace);
            let rows = table.filter(row => matches(row, filter));
            const q = {
                select() { return q; },
                sort(order) {
                    rows = rows.sort((a, b) => {
                        for (const [key, direction] of Object.entries(order)) {
                            if (a[key] < b[key]) return -direction;
                            if (a[key] > b[key]) return direction;
                        }
                        return 0;
                    });
                    return q;
                },
                limit(limit) { rows = rows.slice(0, limit); return q; },
                session(value) { trace.session = value; return q; },
                lean() { return q; },
                then(resolve, reject) {
                    assert.equal(trace.session, tx);
                    return Promise.resolve(clone(one ? rows[0] || null : rows)).then(resolve, reject);
                }
            };
            return q;
        }
        const update = async (filter, changes, options) => {
            assert.equal(options.session, tx);
            let row = table.find(item => matches(item, filter));
            if (!row && options.upsert) {
                row = { _id: oid(sequence++), ...clone(changes.$setOnInsert) };
                table.push(row);
            }
            if (row) Object.assign(row, clone(changes.$set || {}));
            return { matchedCount: row ? 1 : 0 };
        };
        models[name] = {
            find: filter => read(filter, false),
            findOne: filter => read(filter, true),
            exists: filter => read(filter, true),
            updateOne: update,
            async bulkWrite(ops, options) {
                for (const { updateOne } of ops) {
                    await update(updateOne.filter, updateOne.update, { ...options, upsert: true });
                }
            },
            async create(input, options) {
                assert.equal(options.session, tx);
                const created = input.map(row => ({
                    _id: oid(sequence++), status: 'active', createdAt: recent, ...clone(row)
                }));
                table.push(...created);
                return created;
            }
        };
    }
    return { tables, queries, models, service: createService(models) };
}

const req = (membershipId, userId, authVersion = 1) => ({
    tenant: { organizationId: org, membership: { _id: membershipId } },
    user: { _id: userId, authVersion }
});
const kinds = result => result.data.rows.map(row => row.kind).sort();
const input = () => ({
    requestId: '11111111-1111-4111-8111-111111111111',
    title: 'Synthetic notice', body: 'Class update', batchId: batch, audienceRoles: ['parent', 'student']
});
const S = scope(learner, 'student'), P = scope(parent, 'parent'),
    T = scope(teacher, 'tutor'), A = scope(admin, 'admin'), U = scope(other, 'student');

async function selfTest() {
    let count = 0;
    async function test(label, fn) {
        await fn(fixture());
        count++;
        console.log('PASS ' + label);
    }
    await test('Current actor is bound to exact user, tenant, membership, role and auth version', async ({ service }) => {
        assert.deepEqual(await service.authenticate(req(learner, studentUser), 'student', tx), S);
        assert.equal(await service.authenticate(req(learner, otherUser), 'student', tx), null);
        assert.equal(await service.authenticate(req(learner, studentUser), 'admin', tx), null);
        assert.equal(await service.authenticate(req(learner, studentUser, 0), 'student', tx), null);
        assert.deepEqual(await service.authenticate(req(admin, adminUser), 'admin', tx), A);
    });
    await test('Inactive account, membership and organization fail closed', async ({ service, tables }) => {
        tables.User[0].accountStatus = 'suspended';
        assert.equal(await service.authenticate(req(learner, studentUser), 'student', tx), null);
        tables.User[0].accountStatus = 'active';
        tables.Membership[0].status = 'suspended';
        assert.equal(await service.authenticate(req(learner, studentUser), 'student', tx), null);
        tables.Membership[0].status = 'active';
        tables.Organization[0].status = 'archived';
        assert.equal(await service.authenticate(req(learner, studentUser), 'student', tx), null);
    });
    await test('Student and guardian must have verified email', async ({ service, tables }) => {
        delete tables.User[0].emailVerifiedAt;
        assert.equal(await service.authenticate(req(learner, studentUser), 'student', tx), null);
        assert.deepEqual((await service.recipientScope(P, tx)).learners, []);
    });
    await test('Student only sees tenant published roster, finalized attendance and schedule', async ({ service }) => {
        const result = await service.feed(S, tx, now);
        assert.deepEqual(kinds(result), ['assignment_due', 'assignment_published', 'attendance_finalized', 'examination_scheduled']);
        assert(!JSON.stringify(result).includes('PRIVATE TITLE'));
        assert(!JSON.stringify(result).includes('SECRET ANSWER'));
        assert(!JSON.stringify(result).includes('privateMarks'));
        assert.equal(result.data.unreadCount, 4);
    });
    await test('All queries participate in the same transaction and academic queries are tenant scoped', async ({ service, queries }) => {
        await service.feed(S, tx, now);
        assert(queries.every(q => q.session === tx));
        for (const q of queries.filter(q => ['Assignment', 'Submission', 'ClassSession', 'Examination', 'Announcement'].includes(q.name))) {
            assert.equal(q.filter.organizationId, org);
        }
        await assert.rejects(service.feed(S, null, now));
    });
    await test('Unrelated learner has no academic notifications', async ({ service }) => {
        assert.deepEqual(kinds(await service.feed(U, tx, now)), []);
    });
    await test('Guardian receives linked roster events but no student deadline reminder', async ({ service }) => {
        assert.deepEqual(kinds(await service.feed(P, tx, now)), ['assignment_published', 'attendance_finalized', 'examination_scheduled']);
    });
    await test('Revoked guardian immediately loses all academic events and read keys', async ({ service, tables }) => {
        const key = (await service.feed(P, tx, now)).data.rows[0].key;
        tables.ParentStudentLink[0].status = 'revoked';
        assert.deepEqual(kinds(await service.feed(P, tx, now)), ['guardian_revoked']);
        assert.equal((await service.markRead(P, [key], tx, now)).status, 404);
        assert.equal(tables.Notification.length, 0);
        assert.equal((await service.feed(S, tx, now)).data.rows.length, 5);
    });
    await test('Suspended child or inactive user removes guardian academic access', async ({ service, tables }) => {
        tables.Membership[0].status = 'suspended';
        assert.deepEqual(kinds(await service.feed(P, tx, now)), []);
        tables.Membership[0].status = 'active';
        tables.User[0].accountStatus = 'suspended';
        assert.deepEqual(kinds(await service.feed(P, tx, now)), []);
    });
    await test('Unrelated guardian link from another tenant ignored', async ({ service, tables }) => {
        tables.ParentStudentLink[0].organizationId = outside;
        assert.deepEqual(kinds(await service.feed(P, tx, now)), []);
    });
    await test('Submitted work removes deadline event; evaluated work adds generic grade notification', async ({ service, tables }) => {
        tables.Submission.push({ _id: oid(22), organizationId: org, batchId: batch,
            assignmentId: assignment, studentMembershipId: learner, status: 'submitted', submittedAt: recent });
        assert(!kinds(await service.feed(S, tx, now)).includes('assignment_due'));
        assert(kinds(await service.feed(T, tx, now)).includes('submission_received'));
        Object.assign(tables.Submission[0], { status: 'evaluated', evaluatedAt: recent, marks: 18, feedback: 'SECRET FEEDBACK' });
        const result = await service.feed(P, tx, now);
        assert(kinds(result).includes('assignment_evaluated'));
        assert(!JSON.stringify(result).includes('SECRET FEEDBACK'));
    });
    await test('Unfinalized attendance and draft exams hidden; published result only after status transition', async ({ service, tables }) => {
        tables.ClassSession[0].status = 'open';
        tables.Examination[0].status = 'draft';
        assert(!kinds(await service.feed(S, tx, now)).includes('attendance_finalized'));
        assert(!kinds(await service.feed(S, tx, now)).includes('examination_scheduled'));
        tables.Examination[0].status = 'results_published';
        assert(kinds(await service.feed(S, tx, now)).includes('results_published'));
    });
    await test('Tutor reassignment removes old teaching events', async ({ service, tables }) => {
        assert.deepEqual(kinds(await service.feed(T, tx, now)), ['examination_scheduled']);
        tables.Batch[0].tutorMembershipId = admin;
        assert.deepEqual(kinds(await service.feed(T, tx, now)), []);
    });
    await test('Read state idempotent and exact member/role scoped; unknown keys fail', async ({ service, tables }) => {
        const key = (await service.feed(S, tx, now)).data.rows[0].key;
        assert.equal((await service.markRead(S, [key], tx, now)).data.marked, 1);
        assert.equal((await service.markRead(S, [key], tx, now)).data.marked, 0);
        assert.equal((await service.markRead(P, [key], tx, now)).status, 404);
        assert.equal(tables.Notification.length, 1);
        assert.equal((await service.feed(S, tx, now)).data.unreadCount, 3);
    });
    await test('Mark all marks only visible current feed', async ({ service, tables }) => {
        assert.equal((await service.markRead(S, null, tx, now)).data.marked, 4);
        assert.equal(tables.Notification.length, 4);
        assert.equal((await service.feed(S, tx, now)).data.unreadCount, 0);
        assert.equal((await service.feed(P, tx, now)).data.unreadCount, 3);
    });
    await test('Preferences scoped and connection updates cannot be disabled', async ({ service, tables }) => {
        await service.savePreferences(S, { ...DEFAULTS, assignments: false, reminders: false }, tx);
        assert.deepEqual(kinds(await service.feed(S, tx, now)), ['attendance_finalized', 'examination_scheduled']);
        assert.equal((await service.feed(P, tx, now)).data.rows.length, 3);
        tables.GuardianRequest.push({ _id: oid(23), organizationId: org,
            studentMembershipId: learner, parentMembershipId: parent, status: 'pending',
            open: true, createdAt: recent, updatedAt: recent, expiresAt: future });
        assert(kinds(await service.feed(S, tx, now)).includes('guardian_request'));
    });
    await test('Guardian pending request visible to student, confirmed to admin, not unrelated learner', async ({ service, tables }) => {
        tables.GuardianRequest.push({ _id: oid(23), organizationId: org,
            studentMembershipId: learner, parentMembershipId: parent, status: 'pending',
            open: true, createdAt: recent, updatedAt: recent, expiresAt: future });
        assert(kinds(await service.feed(S, tx, now)).includes('guardian_request'));
        assert.deepEqual(kinds(await service.feed(A, tx, now)), []);
        assert.deepEqual(kinds(await service.feed(U, tx, now)), []);
        Object.assign(tables.GuardianRequest[0], { status: 'confirmed', confirmedAt: recent });
        assert.deepEqual(kinds(await service.feed(A, tx, now)), ['guardian_request']);
        tables.GuardianRequest[0].expiresAt = recent;
        assert.deepEqual(kinds(await service.feed(A, tx, now)), []);
    });
    await test('Student, parent, unassigned tutor and foreign batch cannot publish', async ({ service }) => {
        assert.equal((await service.publish(S, input(), tx)).status, 403);
        assert.equal((await service.publish(P, input(), tx)).status, 403);
        assert.equal((await service.publish(T, { ...input(), batchId: foreignBatch }, tx)).status, 403);
        assert.equal((await service.publish(T, { ...input(), batchId: null }, tx)).status, 403);
        assert.equal((await service.publish(T, { ...input(), audienceRoles: ['admin'] }, tx)).status, 403);
    });
    await test('Announcements deduplicate replay, reject changed input and target current batch only', async ({ service, tables }) => {
        const first = await service.publish(T, input(), tx);
        assert.equal(first.status, 201);
        assert.equal((await service.publish(T, input(), tx)).status, 200);
        assert.equal((await service.publish(T, { ...input(), title: 'Another' }, tx)).status, 409);
        assert.equal(tables.Announcement.length, 1);
        assert(kinds(await service.feed(S, tx, now)).includes('announcement'));
        assert(kinds(await service.feed(P, tx, now)).includes('announcement'));
        assert(!kinds(await service.feed(U, tx, now)).includes('announcement'));
        tables.Enrollment[0].status = 'withdrawn';
        assert(!kinds(await service.feed(S, tx, now)).includes('announcement'));
        assert(kinds(await service.feed(S, tx, now)).includes('assignment_published'));
    });
    await test('Admin org-wide announcement, management and archive authorization', async ({ service }) => {
        const result = await service.publish(A, { ...input(), batchId: null, audienceRoles: ['student'] }, tx);
        const id = result.data.announcement._id;
        assert(kinds(await service.feed(U, tx, now)).includes('announcement'));
        assert(!kinds(await service.feed(P, tx, now)).includes('announcement'));
        assert.equal((await service.management(S, tx)).status, 403);
        assert.equal((await service.archive(T, id, tx)).status, 404);
        assert.equal((await service.archive(A, id, tx)).status, 200);
        assert(!kinds(await service.feed(U, tx, now)).includes('announcement'));
    });
    await test('Event keys scoped by role, organization, member, variant; stable on replay', () => {
        const key = eventKey(S, 'assignment_published', assignment);
        assert.equal(key, eventKey(S, 'assignment_published', assignment));
        for (const scope of [P, { ...S, role: 'parent' }, { ...S, organizationId: outside }]) {
            assert.notEqual(key, eventKey(scope, 'assignment_published', assignment));
        }
        assert.notEqual(key, eventKey(S, 'assignment_published', assignment, 'new'));
    });
    await test('Feed cap and sorting, dedupe, expired and future events excluded', () => {
        const events = Array.from({ length: 110 }, (_, i) => ({
            key: String(i).padStart(64, '0'), kind: 'test', category: 'assignments',
            createdAt: new Date(now - i * 1000)
        }));
        const result = buildFeed([...events, events[0], {
            ...events[0], key: 'expired', createdAt: new Date(now - 31 * 86400000)
        }, { ...events[0], key: 'future', createdAt: future }],
        [{ eventKey: events[0].key, readAt: recent }], DEFAULTS, now);
        assert.equal(result.rows.length, 100);
        assert.equal(result.unreadCount, 99);
        assert.equal(result.limited, true);
        assert.equal(result.rows[0].key, events[0].key);
    });
    await test('Archive and preference mutations do not touch academic source records', async ({ service, tables }) => {
        const original = clone(tables.Assignment);
        await service.markRead(S, null, tx, now);
        await service.savePreferences(S, DEFAULTS, tx);
        assert.deepEqual(tables.Assignment, original);
    });
    await test('Installer preserves baseline app and rejects missing/ambiguous anchors', () => {
        const source = fs.readFileSync(path.resolve(__dirname, '../../install/App.baseline.jsx'), 'utf8');
        const patched = patchApp(source);
        assert.equal(patchApp(patched), patched);
        assert(patched.includes('useNotificationFeed'));
        assert(patched.includes('tryStartDesk={tryStartDesk}'));
        assert.throws(() => patchApp('const missing = true;'));
        assert.equal(patchRoutes(patchRoutes('module.exports = router;')), patchRoutes('module.exports = router;'));
        assert(patchServer('await Payment.init();').includes('NotificationPreference').valueOf());
    });
    await test('New route contract admits only declared methods and exact scopes', () => {
        const base = '/organizations/' + org + '/notifications';
        assert(contractRoute('GET', base + '?role=student'));
        assert(contractRoute('PATCH', base + '/read-all'));
        assert(contractRoute('PATCH', base + '/announcements/' + oid(25) + '/archive'));
        assert(!contractRoute('DELETE', base));
        assert(!contractRoute('GET', '/organizations/not-a-tenant/notifications'));
    });
    await test('Live preflight blocks production database and broad roles', () => {
        assert.throws(() => databaseName('mongodb://example.invalid/tutorsphere'));
        assert.throws(() => checkRoles({ authInfo: { authenticatedUserRoles: [
            { role: 'readWriteAnyDatabase', db: 'admin' }
        ] } }, 'tutorsphere_test_172a'));
    });
    console.log(count + ' notification self-tests passed (mocked repository; no MongoDB or SMTP).');
}

module.exports = { selfTest };
