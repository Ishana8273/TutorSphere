'use strict';

const path = require('node:path');
const crypto = require('node:crypto');
const fs = require('node:fs');
const { fork } = require('node:child_process');
const readline = require('node:readline/promises');
const { Writable } = require('node:stream');
const assert = require('node:assert/strict');
const {
    ROOT, SERVER, PORT, AuditError, requireSafe,
    databaseName, readPrivateUri, isolatedEnvironment, checkRoles, runChild
} = require('./session169/isolation.cjs');
const {
    Client, parseCookie, assertNoSecrets, assertRefreshCookie
} = require('./session169/http-client.cjs');

const AUTH = '/auth';
const ORGS = '/organizations';
let child;
let terminal;
let passed = 0;

function stop() {
    if (child && !child.killed) child.kill();
    terminal?.close();
}

function promptInterface(hidden = false) {
    requireSafe(process.stdin.isTTY && process.stdout.isTTY,
        'Run this suite directly in an interactive terminal.');
    const output = hidden
        ? new Writable({ write(_chunk, _enc, done) { done(); } })
        : process.stdout;
    const input = readline.createInterface({
        input: process.stdin,
        output,
        terminal: true,
        historySize: 0
    });
    input.on('SIGINT', () => {
        stop();
        process.exit(130);
    });
    return input;
}

async function ask(label) {
    return (await terminal.question(label + ': ')).trim();
}

async function otp(label) {
    // Normal prompts use the real terminal. Only OTP entry is muted.
    terminal.close();
    terminal = promptInterface(true);
    process.stdout.write(label + ' (six digits, hidden): ');
    let value;
    try {
        value = (await terminal.question('Verification code: ')).trim();
    } finally {
        terminal.close();
        process.stdout.write('\n');
        terminal = promptInterface();
    }
    requireSafe(/^\d{6}$/.test(value), 'Enter exactly six digits. No code was printed.');
    return value;
}

async function step(label, fn) {
    try {
        const result = await fn();
        passed++;
        console.log('PASS ' + label);
        return result;
    } catch (error) {
        console.error('FAIL ' + label);
        throw error;
    }
}

function identity(value) {
    requireSafe(typeof value === 'string' && /^[a-f0-9]{24}$/i.test(value),
        'Expected a MongoDB record ID.');
    return value;
}

function same(actual, expected, message) {
    requireSafe(actual === expected, message);
}

function account(name, role, email) {
    return {
        name,
        role,
        email,
        password: 'Ts!a9-' + crypto.randomBytes(24).toString('hex'),
        client: new Client()
    };
}

function credentials(a) {
    return { email: a.email, password: a.password };
}

const endpoint = (org, suffix = '') => ORGS + '/' + org + suffix;

async function launch(uri) {
    requireSafe(fs.existsSync(path.join(SERVER, 'server.js')),
        'Run from a complete TutorSphere checkout containing server/server.js.');
    const dotenv = require(path.join(SERVER, 'node_modules', 'dotenv'));
    const envPath = path.join(SERVER, '.env');
    requireSafe(fs.existsSync(envPath), 'Existing server/.env with SMTP configuration is required.');
    const config = dotenv.parse(fs.readFileSync(envPath));
    // Use the existing real mail sender, never the ordinary DB credentials.
    for (const name of ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM']) {
        requireSafe(config[name], 'Configure the existing SMTP sender before running live tests.');
    }
    child = fork(__filename, ['--isolated-child'], {
        cwd: SERVER,
        env: isolatedEnvironment(uri, config),
        stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
        execArgv: []
    });
    await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new AuditError(
            'Isolated server did not become ready in 90 seconds.')), 90000);
        const finish = (err) => {
            clearTimeout(timeout);
            if (err) reject(err);
            else resolve();
        };
        child.once('error', () => finish(new AuditError('Could not launch test server.')));
        child.once('exit', () => finish(new AuditError('Test server exited before readiness.')));
        child.on('message', message => {
            if (message.ready === true) finish();
            if (message.error) finish(new AuditError(message.error));
        });
    });
    console.log('Isolated server ready on loopback port ' + PORT + '.');
}

async function register(a) {
    const c = a.client;
    const body = {
        firstName: 'Integration',
        lastName: a.name,
        roles: [a.role],
        ...credentials(a)
    };
    await step(a.name + ': real registration creates pending account', async () => {
        const { data } = await c.request('POST', AUTH + '/register', 201, body);
        a.id = identity(data?.user?._id);
        same(data.user.accountStatus, 'pending', 'Account was not pending.');
        requireSafe(data.verificationEmailSent === true,
            'Verification email delivery was not reported successful.');
    });
    await step(a.name + ': pending account cannot sign in', () =>
        c.request('POST', AUTH + '/login', 403, credentials(a)));
    const code = await otp('Open the controlled ' + a.name + ' inbox and enter verification code');
    await step(a.name + ': legitimate verification activates account', () =>
        c.request('POST', AUTH + '/verify-email', 200, { ...credentials(a), code }));
    await step(a.name + ': consumed verification code cannot activate again', () =>
        c.request('POST', AUTH + '/verify-email', 400, { ...credentials(a), code }));
    await step(a.name + ': authenticated identity matches verified user', async () => {
        const data = await c.login(a.email, a.password);
        same(data.user._id, a.id, 'Login returned wrong identity.');
        same(data.user.accountStatus, 'active', 'Verified account not active.');
        const me = await c.request('GET', AUTH + '/me', 200);
        same(me.data?.user?._id, a.id, 'Identity endpoint mismatch.');
        requireSafe(me.data.user.roles.includes(a.role), 'Expected account role missing.');
    });
}

async function sessions(a, other) {
    const c = a.client;
    await step('Wrong password is denied', () => new Client()
        .request('POST', AUTH + '/login', 401, {
            email: a.email,
            password: a.password + 'wrong'
        }));
    await step('Forged access token is denied', async () => {
        const bad = new Client();
        bad.access = 'forged.token.value';
        await bad.request('GET', AUTH + '/me', 401);
    });
    const deviceB = new Client();
    const first = await step('Independent device signs in with its own session', async () => {
        const deviceA = await c.login(a.email, a.password);
        const b = await deviceB.login(a.email, a.password);
        requireSafe(identity(deviceA.session.id) !== identity(b.session.id) &&
            c.cookie !== deviceB.cookie, 'Device sessions were not independent.');
        return deviceA.session.id;
    });
    await step('Wrong Origin refresh is denied without consuming cookie', async () => {
        const old = c.cookie;
        await c.request('POST', AUTH + '/refresh', 403, undefined, {
            origin: 'https://untrusted.invalid'
        });
        same(c.cookie, old, 'Local cookie changed.');
    });
    const old = c.cookie;
    await step('Refresh rotates cookie and session ID', async () => {
        const result = await c.refresh();
        requireSafe(c.cookie !== old && identity(result.session.id) !== first,
            'Refresh did not rotate the session.');
        same(result.user._id, a.id, 'Refresh returned wrong account.');
    });
    await step('Old cookie replay revokes replacement family', async () => {
        await new Client().request('POST', AUTH + '/refresh', 401, undefined, {
            cookie: old
        });
        await c.request('POST', AUTH + '/refresh', 401);
    });
    await step('Independent device survives another family replay', async () => {
        const result = await deviceB.refresh();
        same(result.user._id, a.id, 'Other device identity mismatch.');
    });
    await step('Single logout revokes only its own family', async () => {
        await c.login(a.email, a.password);
        const cookie = c.cookie;
        await c.request('POST', AUTH + '/logout', 200);
        await new Client().request('POST', AUTH + '/refresh', 401, undefined, { cookie });
        await deviceB.refresh();
    });
    await step('Logout-all revokes both current device families, not another user', async () => {
        await c.login(a.email, a.password);
        const firstCookie = c.cookie;
        const secondCookie = deviceB.cookie;
        await c.request('POST', AUTH + '/logout-all', 200);
        for (const cookie of [firstCookie, secondCookie]) {
            await new Client().request('POST', AUTH + '/refresh', 401, undefined, { cookie });
        }
        const result = await other.client.refresh();
        same(result.user._id, other.id, 'Other user session changed.');
        await c.login(a.email, a.password);
    });
}

async function createOrg(admin, type, name) {
    const { data } = await admin.client.request('POST', ORGS, 201, { name, type });
    const org = identity(data.organization._id);
    const membership = data.membership;
    same(membership.organizationId, org, 'Creator membership has wrong tenant.');
    same(membership.userId, admin.id, 'Creator membership has wrong user.');
    same(membership.status, 'active', 'Creator membership not active.');
    const expected = type === 'solo' ? ['admin', 'tutor'] : ['admin'];
    requireSafe(membership.roles.length === expected.length &&
        expected.every(role => membership.roles.includes(role)),
        'Creator received unexpected organization roles.');
    return org;
}

async function invite(admin, org, a, wrongActor) {
    const c = a.client;
    const { data } = await admin.client.request('POST', endpoint(org, '/invitations'), 201, {
        email: a.email,
        role: a.role
    });
    const id = identity(data.invitation._id);
    const route = ORGS + '/invitations/' + id + '/accept';
    if (wrongActor) await wrongActor.client.request('POST', route, 404);
    const { data: accepted } = await c.request('POST', route, 200);
    const membership = accepted.membership;
    same(membership.organizationId, org, 'Accepted membership tenant mismatch.');
    same(membership.userId, a.id, 'Accepted membership user mismatch.');
    requireSafe(membership.roles.includes(a.role), 'Accepted role missing.');
    await c.request('POST', route, 404);
    return identity(membership._id);
}

async function tenants(adminA, adminB, student, parent) {
    const prefix = 'Integration ' + crypto.randomBytes(5).toString('hex');
    const a = await step('Create real independent solo workspace', () =>
        createOrg(adminA, 'solo', prefix + ' A'));
    const b = await step('Create separate institute workspace', () =>
        createOrg(adminB, 'institute', prefix + ' B'));
    await step('Student cannot create organizations', () =>
        student.client.request('POST', ORGS, 403, {
            name: prefix + ' Denied',
            type: 'solo'
        }));
    await step('No unauthenticated or cross-tenant workspace access', async () => {
        await new Client().request('GET', endpoint(a), 401);
        await adminB.client.request('GET', endpoint(a), 404);
        await adminA.client.request('GET', endpoint(b, '/members'), 404);
        await student.client.request('GET', endpoint(a), 404);
        await adminA.client.request('GET', endpoint('bad-id'), 400);
    });
    const sa = await step('Invitation addressed to student cannot be stolen or replayed', () =>
        invite(adminA, a, student, parent));
    const sb = await step('Same student has a distinct tenant B membership', () =>
        invite(adminB, b, student));
    const pa = await step('Guardian joins tenant A only via own invitation', () =>
        invite(adminA, a, parent));
    requireSafe(sa !== sb, 'Membership IDs reused across organizations.');
    await step('Student organization listing contains only accepted memberships', async () => {
        const { data } = await student.client.request('GET', ORGS, 200);
        const ids = data.organizations.map(row => row.organization._id);
        requireSafe(ids.length === 2 && ids.includes(a) && ids.includes(b),
            'Student workspace list is not correctly scoped.');
        const details = await student.client.request('GET', endpoint(a), 200);
        same(details.data.membership._id, sa, 'Workspace detail membership mismatch.');
    });
    await step('Membership roles gate administration, finance and tutor endpoints', async () => {
        for (const suffix of ['/members', '/finance-analytics', '/my-teaching-batches']) {
            await student.client.request('GET', endpoint(a, suffix), 403);
        }
        await parent.client.request('GET', endpoint(a, '/my-attendance'), 403);
        await adminA.client.request('GET', endpoint(a, '/my-teaching-batches'), 200);
    });
    await step('Foreign membership ID cannot be suspended by tenant A administrator', () =>
        adminA.client.request('PATCH', endpoint(a, '/members/' + sb + '/status'), 404, {
            status: 'suspended'
        }));
    await step('Suspension revokes tenant A access, not tenant B; restoration works', async () => {
        const route = endpoint(a, '/members/' + sa + '/status');
        await adminA.client.request('PATCH', route, 200, { status: 'suspended' });
        await student.client.request('GET', endpoint(a), 404);
        await student.client.request('GET', endpoint(b), 200);
        await adminA.client.request('PATCH', route, 200, { status: 'active' });
        await student.client.request('GET', endpoint(a), 200);
    });
    return { a, b, sa, sb, pa };
}

async function guardians(adminA, adminB, student, parent, t) {
    const { a, b, sa, sb, pa } = t;
    const p = parent.client;
    const s = student.client;
    const admin = adminA.client;
    const requests = endpoint(a, '/guardian-requests');
    const children = endpoint(a, '/my-children');
    const links = endpoint(a, '/parent-student-links');
    const month = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit'
    }).formatToParts(new Date());
    const parts = Object.fromEntries(month.map(x => [x.type, x.value]));
    const childAttendance = id => children + '/' + id +
        '/attendance?month=' + parts.year + '-' + parts.month;
    const pair = { studentMembershipId: sa, parentMembershipId: pa, relationship: 'parent' };
    const input = { studentMembershipId: sa, relationship: 'parent' };
    const privateRead = { noStore: true };

    const empty = async () => {
        const { data } = await p.request('GET', children, 200, undefined, privateRead);
        same(data.children.length, 0, 'Unapproved/revoked child unexpectedly visible.');
        await p.request('GET', childAttendance(sa), 404);
    };
    await step('No child data before consent; guardian cannot access unrelated tenant', async () => {
        await empty();
        await p.request('GET', endpoint(b, '/my-children'), 404);
        await admin.request('POST', links, 403, pair);
        await p.request('POST', requests, 404, { ...input, studentMembershipId: sb });
    });
    const requestId = await step('Guardian submits scoped request with trusted origin', async () => {
        await p.request('POST', requests, 403, input, { origin: 'https://untrusted.invalid' });
        const { data } = await p.request('POST', requests, 201, input, privateRead);
        same(data.request.status, 'pending', 'Request did not start pending.');
        same(data.request.studentMembershipId, sa, 'Request target mismatch.');
        return identity(data.request._id);
    });
    const decision = requests + '/' + requestId + '/decision';
    const approve = { action: 'approve', relationshipVerified: true };
    await step('Parent cannot self-approve; admin cannot skip student confirmation', async () => {
        await p.request('PATCH', decision, 403, approve);
        await admin.request('PATCH', decision, 409, approve);
        await adminB.client.request('PATCH',
            endpoint(b, '/guardian-requests/' + requestId + '/decision'), 404, approve);
        await empty();
    });
    await step('Guardian request listings are restricted by role and tenant', async () => {
        for (const [client, view] of [[p, 'parent'], [s, 'student'], [admin, 'admin']]) {
            const { data } = await client.request('GET', requests + '?view=' + view,
                200, undefined, privateRead);
            requireSafe(data.requests.some(r => r._id === requestId),
                'Expected scoped request missing.');
            requireSafe(!JSON.stringify(data.requests).includes(parent.email) &&
                !JSON.stringify(data.requests).includes(student.email),
                'Guardian listing exposed account email.');
        }
        await p.request('GET', requests + '?view=admin', 403);
    });
    await step('Student confirms but confirmation alone does not disclose attendance', async () => {
        const { data } = await s.request('PATCH', decision, 200, { action: 'confirm' });
        same(data.request.status, 'confirmed', 'Request not confirmed.');
        await empty();
    });
    await step('Independent administrator must attest relationship review', async () => {
        await admin.request('PATCH', decision, 400, { action: 'approve' });
        const { data } = await admin.request('PATCH', decision, 200, approve);
        same(data.request.status, 'approved', 'Request not approved.');
    });
    await step('Approved guardian sees exactly the authorized child and can read attendance', async () => {
        const { data } = await p.request('GET', children, 200, undefined, privateRead);
        same(data.children.length, 1, 'Guardian child list size mismatch.');
        same(data.children[0].studentMembershipId, sa, 'Wrong child visible.');
        const attendance = await p.request('GET', childAttendance(sa),
            200, undefined, privateRead);
        same(attendance.data?.report?.studentMembershipId, sa,
            'Attendance returned a different learner.');
        requireSafe(Array.isArray(attendance.data.report.records),
            'Attendance records missing.');
        await p.request('GET', childAttendance(sb), 404);
    });
    await step('Suspended learner loses guardian visibility; restored membership returns it', async () => {
        const route = endpoint(a, '/members/' + sa + '/status');
        await admin.request('PATCH', route, 200, { status: 'suspended' });
        await empty();
        await admin.request('PATCH', route, 200, { status: 'active' });
        const { data } = await p.request('GET', children, 200, undefined, privateRead);
        same(data.children.length, 1, 'Restored learner did not reappear.');
        await p.request('GET', childAttendance(sa), 200, undefined, privateRead);
    });
    const linkId = await step('Approved relationship exists only in tenant A', async () => {
        const { data } = await admin.request('GET', links, 200);
        const matches = data.links.filter(l =>
            l.parentMembershipId === pa && l.studentMembershipId === sa);
        same(matches.length, 1, 'Expected exactly one active guardian link.');
        const id = identity(matches[0]._id);
        await adminB.client.request('PATCH', endpoint(b, '/parent-student-links/' + id + '/status'),
            404, { status: 'revoked' });
        return id;
    });
    await step('Revocation blocks subsequent child reads; direct restoration forbidden', async () => {
        const route = links + '/' + linkId + '/status';
        await admin.request('PATCH', route, 200, { status: 'revoked' });
        await empty();
        await admin.request('PATCH', route, 403, { status: 'active' });
        await empty();
    });
}

async function resetPassword(a) {
    const c = a.client;
    const other = new Client();
    await step('Password reset fixture has two active devices', async () => {
        await c.login(a.email, a.password);
        await other.login(a.email, a.password);
        await c.request('GET', AUTH + '/me', 200);
        await other.request('GET', AUTH + '/me', 200);
    });
    await step('Request real password-reset email', () =>
        new Client().request('POST', AUTH + '/forgot-password', 200, { email: a.email }));
    const code = await otp('Open the controlled reset inbox');
    const fresh = 'Reset!9-' + crypto.randomBytes(24).toString('hex');
    await step('Password reset consumes code and revokes old access and refresh credentials', async () => {
        // Ensure tokens are still valid before asserting they were revoked by reset.
        await c.request('GET', AUTH + '/me', 200);
        await other.request('GET', AUTH + '/me', 200);
        const input = { email: a.email, code, password: fresh };
        await new Client().request('POST', AUTH + '/reset-password', 200, input);
        await new Client().request('POST', AUTH + '/reset-password', 400, input);
        for (const device of [c, other]) {
            await device.request('GET', AUTH + '/me', 401);
            await device.request('POST', AUTH + '/refresh', 401);
        }
        await new Client().request('POST', AUTH + '/login', 401, credentials(a));
        const result = await c.login(a.email, fresh);
        same(result.user._id, a.id, 'Password reset changed account identity.');
        a.password = fresh;
    });
}

async function live() {
    const uri = readPrivateUri(process.env.TS_INTEGRATION_URI_FILE);
    const db = databaseName(uri);
    terminal = promptInterface();
    console.log('Session 169: only a fresh disposable test database is permitted.');
    console.log('Four controlled email inboxes/aliases and five real OTP emails required.');
    console.log('Normal inputs are visible; passwords and OTPs are not printed.');
    const confirmation = await ask('Type the exact test database name (' + db + ')');
    same(confirmation, db, 'Database confirmation did not match.');
    const accounts = [];
    for (const [name, role] of [
        ['AdminA', 'tutor'], ['AdminB', 'tutor'],
        ['Learner', 'student'], ['Guardian', 'parent']
    ]) {
        const email = (await ask('Controlled ' + name + ' email address')).toLowerCase();
        requireSafe(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) &&
            !accounts.some(a => a.email === email), 'Supply four distinct valid controlled email addresses.');
        accounts.push(account(name, role, email));
    }
    same(await ask('Type TEST ONLY to confirm all four inboxes are controlled by you'),
        'TEST ONLY', 'Live run not confirmed.');
    await launch(uri);
    await step('Unauthenticated identity and tenant listings are denied', async () => {
        const c = new Client();
        await c.request('GET', AUTH + '/me', 401);
        await c.request('GET', ORGS, 401);
    });
    for (const a of accounts) await register(a);
    const [adminA, adminB, student, parent] = accounts;
    await step('Duplicate email registration is rejected', () =>
        new Client().request('POST', AUTH + '/register', 409, {
            firstName: 'Integration',
            lastName: 'Duplicate',
            roles: ['tutor'],
            ...credentials(adminA)
        }));
    await sessions(adminA, adminB);
    const t = await tenants(adminA, adminB, student, parent);
    await guardians(adminA, adminB, student, parent, t);
    await step('Account role upgrade cannot grant tenant tutor/admin permissions', async () => {
        const c = student.client;
        await c.request('POST', AUTH + '/roles', 400, {
            role: 'admin', password: student.password, adultConfirmed: true
        });
        const { data } = await c.request('POST', AUTH + '/roles', 200, {
            role: 'tutor', password: student.password, adultConfirmed: true
        });
        requireSafe(data.roles.includes('tutor') && data.roles.includes('student'),
            'Expected global role upgrade missing.');
        await c.request('GET', endpoint(t.a, '/my-teaching-batches'), 403);
        await c.request('GET', endpoint(t.a, '/members'), 403);
    });
    await resetPassword(student);
    console.log('\n' + passed + ' live integration scenario groups passed.');
    console.log('Isolated test data retained for manual inspection; no database was deleted.');
}

async function selfTest() {
    const tests = [
        ['Explicit test database accepted', () =>
            assert.equal(databaseName('mongodb+srv://u:p@host/tutorsphere_test_169a?retryWrites=true&w=majority'),
                'tutorsphere_test_169a')],
        ['Production name rejected', () =>
            assert.throws(() => databaseName('mongodb://host/tutorsphere'))],
        ['Implicit database rejected', () =>
            assert.throws(() => databaseName('mongodb://host/'))],
        ['Database override option rejected', () =>
            assert.throws(() => databaseName('mongodb://host/tutorsphere_test_a?dbName=production'))],
        ['Insecure TLS option rejected', () =>
            assert.throws(() => databaseName('mongodb://host/tutorsphere_test_a?tlsAllowInvalidCertificates=true'))],
        ['TLS-disable option rejected', () =>
            assert.throws(() => databaseName('mongodb://host/tutorsphere_test_a?tls=false'))],
        ['URI file inside project rejected', () =>
            assert.throws(() => readPrivateUri(__filename, ROOT))],
        ['Restricted test role accepted', () =>
            checkRoles({ authInfo: { authenticatedUserRoles: [
                { role: 'readWrite', db: 'tutorsphere_test_a' }
            ] } }, 'tutorsphere_test_a')],
        ['Broad database role rejected', () =>
            assert.throws(() => checkRoles({ authInfo: { authenticatedUserRoles: [
                { role: 'readWriteAnyDatabase', db: 'admin' }
            ] } }, 'tutorsphere_test_a'))],
        ['Extra roles rejected', () =>
            assert.throws(() => checkRoles({ authInfo: { authenticatedUserRoles: [
                { role: 'readWrite', db: 'tutorsphere_test_a' },
                { role: 'read', db: 'ordinary' }
            ] } }, 'tutorsphere_test_a'))],
        ['Fresh secrets, dedicated port, and test URI', () => {
            const uri = 'mongodb://host/tutorsphere_test_a';
            const a = isolatedEnvironment(uri, { SMTP_HOST: 'example.invalid' });
            const b = isolatedEnvironment(uri);
            assert.equal(a.MONGODB_URI, uri);
            assert.equal(a.PORT, '5099');
            assert.notEqual(a.ACCESS_TOKEN_SECRET, b.ACCESS_TOKEN_SECRET);
            assert.notEqual(a.ACCESS_TOKEN_SECRET, a.REFRESH_TOKEN_SECRET);
            assert.equal(a.SMTP_HOST, 'example.invalid');
        }],
        ['Cookie parser preserves value and checks attributes', () => {
            const c = parseCookie(['other=value', 'tutorsphere_refresh=abc; Path=/api/v1/auth; HttpOnly; SameSite=Strict']);
            assert.equal(c.value, 'abc');
            assertRefreshCookie(c);
        }],
        ['Missing HttpOnly rejected', () =>
            assert.throws(() => assertRefreshCookie(parseCookie([
                'tutorsphere_refresh=abc; Path=/api/v1/auth; SameSite=Strict'
            ])))],
        ['Nested secret field rejected', () =>
            assert.throws(() => assertNoSecrets({ data: { user: { passwordHash: 'x' } } }))],
        ['Access token field accepted', () =>
            assertNoSecrets({ data: { tokens: { accessToken: 'synthetic' } } })],
        ['Transport sets exact loopback origin and refuses redirect', async () => {
            const original = global.fetch;
            try {
                global.fetch = async (url, options) => {
                    assert.equal(url, 'http://127.0.0.1:5099/api/v1/auth/me');
                    assert.equal(options.headers.Origin, 'http://localhost:5173');
                    assert.equal(options.redirect, 'error');
                    return new Response(JSON.stringify({ success: true,
                        data: { user: { _id: 'synthetic' } } }), {
                        status: 200, headers: { 'Cache-Control': 'no-store' }
                    });
                };
                await new Client().request('GET', AUTH + '/me', 200, undefined, {
                    noStore: true
                });
            } finally {
                global.fetch = original;
            }
        }],
        ['HTTP mismatch fails without including response contents', async () => {
            const original = global.fetch;
            try {
                global.fetch = async () => new Response('private synthetic data', { status: 500 });
                await assert.rejects(new Client().request('GET', AUTH + '/me', 200),
                    error => error.message === 'Expected HTTP 200, received 500.');
            } finally {
                global.fetch = original;
            }
        }],
        ['No-store requirement is enforced on sensitive HTTP data', async () => {
            const original = global.fetch;
            try {
                global.fetch = async () => new Response(JSON.stringify({ success: true }), {
                    status: 200
                });
                await assert.rejects(new Client().request('GET', AUTH + '/me', 200,
                    undefined, { noStore: true }), /Cache-Control/);
            } finally {
                global.fetch = original;
            }
        }],
        ['HTTP application response cannot disclose a refresh token', async () => {
            const original = global.fetch;
            try {
                global.fetch = async () => new Response(JSON.stringify({
                    success: true, data: { tokens: { refreshToken: 'synthetic' } }
                }), { status: 200 });
                await assert.rejects(new Client().request('POST', AUTH + '/refresh', 200),
                    /private credential/);
            } finally {
                global.fetch = original;
            }
        }]
    ];
    for (const [label, fn] of tests) {
        await fn();
        console.log('PASS ' + label);
    }
    console.log(tests.length + ' runner self-tests passed (no network or database).');
}

if (process.argv[2] === '--isolated-child') {
    runChild();
} else if (process.argv[2] === '--self-test') {
    selfTest().catch(() => {
        console.error('Runner self-test failed.');
        process.exitCode = 1;
    });
} else {
    process.once('SIGINT', () => { stop(); process.exit(130); });
    process.once('SIGTERM', () => { stop(); process.exit(143); });
    live().catch(error => {
        console.error(error instanceof AuditError ? error.message :
            'Unexpected runner error. No raw response or credentials printed.');
        console.error(passed + ' completed groups; remaining live checks are unverified.');
        process.exitCode = 1;
    }).finally(stop);
}
