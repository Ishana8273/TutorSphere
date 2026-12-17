'use strict';

// Local dependency/contract checks. No database connection is opened.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const v = require('../server/validators/notificationValidator');
const Notification = require('../server/models/Notification');
const Announcement = require('../server/models/Announcement');
const Preference = require('../server/models/NotificationPreference');
const routes = require('../server/routes/notificationRoutes');

let count = 0;
function test(name, fn) {
    fn();
    console.log('PASS ' + name);
    count++;
}
const body = {
    requestId: '11111111-1111-4111-8111-111111111111',
    batchId: null, title: 'Valid notice', body: 'A valid message', audienceRoles: ['student']
};
test('Zod rejects client-supplied tenant or membership scope', () => {
    assert(v.announcement.safeParse(body).success);
    assert(!v.announcement.safeParse({ ...body, organizationId: '0'.repeat(24) }).success);
    assert(!v.roleQuery.safeParse({ role: 'student', membershipId: '0'.repeat(24) }).success);
});
test('Zod validates UUID, roles, audience uniqueness, text and batch ID', () => {
    for (const changes of [
        { requestId: 'bad' }, { audienceRoles: ['owner'] }, { audienceRoles: ['student', 'student'] },
        { title: 'x' }, { body: ' ' }, { body: 'x'.repeat(1501) }, { batchId: 'bad' }
    ]) assert(!v.announcement.safeParse({ ...body, ...changes }).success);
});
test('Feed query and read keys are strictly validated', () => {
    assert(v.feedQuery.safeParse({ role: 'tutor' }).success);
    assert(!v.feedQuery.safeParse({ role: 'tutor', page: '6' }).success);
    assert(!v.feedQuery.safeParse({ role: ['admin', 'student'] }).success);
    const key = 'a'.repeat(64);
    assert(v.mark.safeParse({ keys: [key] }).success);
    assert(!v.mark.safeParse({ keys: [key, key] }).success);
    assert(!v.mark.safeParse({ keys: ['bad'] }).success);
});
test('Preferences require strict booleans and cannot disable guardian updates', () => {
    const defaults = { assignments: true, attendance: true, examinations: true,
        announcements: true, reminders: true };
    assert(v.preferences.safeParse(defaults).success);
    assert(!v.preferences.safeParse({ ...defaults, connections: false }).success);
    assert(!v.preferences.safeParse({ ...defaults, reminders: 'false' }).success);
});
test('Read acknowledgement unique index and TTL declared', () => {
    const indexes = Notification.schema.indexes();
    assert(indexes.some(([keys, opts]) => keys.organizationId === 1 &&
        keys.membershipId === 1 && keys.role === 1 && keys.eventKey === 1 && opts.unique));
    assert(indexes.some(([keys, opts]) => keys.expiresAt === 1 && opts.expireAfterSeconds === 0));
});
test('Announcement and preferences unique scope indexes declared', () => {
    assert(Announcement.schema.indexes().some(([keys, opts]) => keys.organizationId === 1 &&
        keys.authorMembershipId === 1 && keys.requestId === 1 && opts.unique));
    assert(Preference.schema.indexes().some(([keys, opts]) => keys.organizationId === 1 &&
        keys.membershipId === 1 && keys.role === 1 && opts.unique));
});
test('Router declares all seven new endpoints', () => {
    const expected = ['get /', 'patch /read', 'patch /read-all', 'patch /preferences',
        'get /announcements', 'post /announcements', 'patch /announcements/:announcementId/archive'];
    const actual = routes.stack.filter(layer => layer.route).flatMap(layer =>
        Object.keys(layer.route.methods).map(method => method + ' ' + layer.route.path));
    assert.deepEqual(actual.sort(), expected.sort());
});
test('Parent route uses authentication and tenant guard before notification child', () => {
    const source = fs.readFileSync(path.join(__dirname, '../server/routes/organizationRoutes.js'), 'utf8');
    assert(/router\.use\("\/:organizationId\/notifications", authenticateUser, requireTenant,\s*require\("\.\/notificationRoutes"\)\);/.test(source));
});
console.log(count + ' installed notification checks passed (no MongoDB).');
