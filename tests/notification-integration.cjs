'use strict';

const path = require('node:path');
const crypto = require('node:crypto');
const fs = require('node:fs');
const { fork } = require('node:child_process');
const readline = require('node:readline/promises');
const { Writable } = require('node:stream');
const {
    SERVER, PORT, AuditError, requireSafe,
    databaseName, readPrivateUri, isolatedEnvironment, preflight, runChild
} = require('./session172/isolation.cjs');
const {
    Client
} = require('./session172/http-client.cjs');

const AUTH = '/auth';
const ORGS = '/organizations';
let child;
let terminal;
let passed = 0;

function stop() {
    if (child && !child.killed) child.kill();
    terminal?.close();
}

let otpMasked = false;

function promptInterface() {
    requireSafe(process.stdin.isTTY && process.stdout.isTTY,
        'Run this suite directly in an interactive terminal.');

    // Keep ONE readline interface for the whole run. Never close/reopen stdin
    // between normal prompts and OTP prompts (important on Windows terminals).
    const output = new Writable({
        write(chunk, encoding, done) {
            if (!otpMasked) process.stdout.write(chunk, encoding);
            done();
        }
    });
    Object.defineProperties(output, {
        isTTY: { get: () => process.stdout.isTTY },
        columns: { get: () => process.stdout.columns }
    });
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
    // Never forward readline's OTP output. Print only asterisks based on
    // the current line length, without inspecting or logging its characters.
    console.log(label);
    const prompt = 'OTP (six digits): ';
    const renderMask = (_character, key) => {
        if (key?.name === 'return' || key?.name === 'enter') return;
        const count = Math.min(terminal.line.length, 6);
        process.stdout.write('\r' + prompt + '*'.repeat(count) +
            ' '.repeat(6 - count));
        process.stdout.write('\r' + prompt + '*'.repeat(count));
    };
    otpMasked = true;
    process.stdout.write(prompt);
    process.stdin.on('keypress', renderMask);
    let value;
    try {
        value = (await terminal.question(prompt)).trim();
    } finally {
        process.stdin.removeListener('keypress', renderMask);
        otpMasked = false;
        process.stdout.write('\n');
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

async function invite(admin, org, a, wrongActor, role = a.role) {
    const c = a.client;
    const { data } = await admin.client.request('POST', endpoint(org, '/invitations'), 201, {
        email: a.email,
        role
    });
    const id = identity(data.invitation._id);
    const route = ORGS + '/invitations/' + id + '/accept';
    if (wrongActor) await wrongActor.client.request('POST', route, 404);
    const { data: accepted } = await c.request('POST', route, 200);
    const membership = accepted.membership;
    same(membership.organizationId, org, 'Accepted membership tenant mismatch.');
    same(membership.userId, a.id, 'Accepted membership user mismatch.');
    requireSafe(membership.roles.includes(role), 'Accepted role missing.');
    await c.request('POST', route, 404);
    return identity(membership._id);
}


const { runNotifications } = require('./session172/live.cjs');
const { selfTest } = require('./session172/self-test.cjs');

async function live() {
    const uri = readPrivateUri(process.env.TS_INTEGRATION_URI_FILE);
    const db = databaseName(uri);
    console.log('Session 172: read-only preflight before any email prompts.');
    await preflight(uri, console.log);
    terminal = promptInterface();
    console.log('Five controlled adult test inboxes/aliases and five real registration OTPs required.');
    console.log('Normal input is visible; OTPs are masked with asterisks.');
    same(await ask('Type the exact test database name (' + db + ')'),
        db, 'Database confirmation did not match.');
    const accounts = [];
    for (const [name, role] of [
        ['Tutor', 'tutor'], ['Admin', 'tutor'],
        ['Learner', 'student'], ['Guardian', 'parent'], ['OtherLearner', 'student']
    ]) {
        const email = (await ask('Controlled ' + name + ' email address')).toLowerCase();
        requireSafe(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) &&
            !accounts.some(a => a.email === email),
            'Supply five distinct valid controlled email addresses.');
        accounts.push(account(name, role, email));
    }
    same(await ask('Type TEST ONLY to confirm that all five accounts and relationships are synthetic'),
        'TEST ONLY', 'Live run not confirmed.');
    // The child preflights again before loading the real server.
    await launch(uri);
    for (const a of accounts) await register(a);
    await step('Refresh each verified account before starting the notification lifecycle', async () => {
        for (const a of accounts) {
            const session = await a.client.refresh();
            same(session.user._id, a.id, 'Refresh changed fixture identity.');
        }
    });
    const [tutor, admin, student, parent, other] = accounts;
    const suffix = crypto.randomBytes(5).toString('hex');
    const outside = await step('Create separate solo tenant', () =>
        createOrg(tutor, 'solo', 'Notification Outside ' + suffix));
    const org = await step('Create institute with independent admin', () =>
        createOrg(admin, 'institute', 'Notification Institute ' + suffix));
    await step('Admin cannot read unrelated solo tenant', () =>
        admin.client.request('GET', endpoint(outside), 404));
    const outsideStudent = await step('Student joins outside tenant', () =>
        invite(tutor, outside, student));
    const learner = await step('Student joins institute via addressed invitation', () =>
        invite(admin, org, student, parent));
    const teacher = await step('Tutor accepts institute tutor membership', () =>
        invite(admin, org, tutor));
    const guardian = await step('Guardian joins institute', () =>
        invite(admin, org, parent));
    const otherLearner = await step('Second student joins institute', () =>
        invite(admin, org, other));
    await runNotifications({
        org, outside, learner, outsideStudent, teacher, guardian,
        admin, tutor, student, parent, other, otherLearner, step
    });
    console.log('\n' + passed + ' live notification and fixture scenario groups passed.');
    console.log('Test data retained in the disposable database; no automatic deletion.');
}

async function main() {
    const option = process.argv[2];
    if (option === '--isolated-child') return runChild();
    if (option === '--self-test') return selfTest();
    if (option === '--preflight') {
        const uri = readPrivateUri(process.env.TS_INTEGRATION_URI_FILE);
        await preflight(uri, console.log);
        console.log('Preflight passed. No account, collection or record was created.');
        return;
    }
    requireSafe(option === '--live',
        'Use --self-test, --preflight or --live.');
    await live();
}

process.once('SIGINT', () => { stop(); process.exit(130); });
process.once('SIGTERM', () => { stop(); process.exit(143); });
main().catch(error => {
    console.error(error instanceof AuditError ? error.message :
        'Unexpected integration runner error. No raw response or credentials printed.');
    console.error(passed + ' completed groups; remaining live checks are unverified.');
    process.exitCode = 1;
}).finally(stop);
