const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const src = path.resolve(__dirname, '../client/src');
const moduleUrl = name => pathToFileURL(path.join(src, name)).href;
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => {
    let resolve;
    let reject;
    const promise = new Promise((yes, no) => {
        resolve = yes;
        reject = no;
    });
    return { promise, resolve, reject };
};
const success = data => ({ ok: true, status: 200, json: async () => ({ success: true, data }) });
const failure = status => ({ ok: false, status, json: async () => ({ success: false, message: `HTTP ${status}` }) });
let version = 0;

async function setup(handler, { signedIn = true } = {}) {
    const calls = [];
    let loginCount = 0;
    global.fetch = async (url, options) => {
        const route = new URL(url).pathname.replace(/^\/api\/v1/, '') + new URL(url).search;
        const call = { route, ...options };
        calls.push(call);
        if (route === '/auth/login') {
            const email = JSON.parse(options.body).email;
            return success({ tokens: { accessToken: `token-${++loginCount}` }, user: { email } });
        }
        const result = await handler(call);
        if (result !== undefined) return result;
        if (route === '/auth/me') return success({ user: { email: 'test@example.invalid' } });
        if (route === '/auth/logout') return success({});
        if (route === '/auth/refresh') return success({ tokens: { accessToken: 'refreshed-token' } });
        return success({ route, nested: { value: 1 } });
    };
    const api = await import(`${moduleUrl('api.js')}?test=${++version}`);
    if (signedIn) await api.login('first@example.invalid', 'test-only');
    return { api, calls, count: route => calls.filter(call => call.route === route).length };
}

(async () => {
    let passed = 0;
    async function test(name, task) {
        await task();
        passed += 1;
        console.log('PASS', name);
    }
    const { createReadPool, settleReads } = await import(moduleUrl('readPool.js'));
    const course = '/organizations/a/courses';

    await test('Identical simultaneous GETs share one request and independent response objects', async () => {
        const hold = deferred();
        const { api, count } = await setup(call => call.route === course ? hold.promise : undefined);
        const a = api.workspaceRead('a', '/courses');
        const b = api.workspaceRead('a', '/courses');
        await tick();
        assert.equal(count(course), 1);
        hold.resolve(success({ nested: { value: 1 } }));
        const [first, second] = await Promise.all([a, b]);
        first.nested.value = 2;
        assert.equal(second.nested.value, 1);
    });
    await test('Sequential reads always revalidate; no completed response cache', async () => {
        let revoked = false;
        const { api, count } = await setup(call => call.route === course && revoked ? failure(403) : undefined);
        await api.workspaceRead('a', '/courses');
        revoked = true;
        await assert.rejects(api.workspaceRead('a', '/courses'), { status: 403 });
        assert.equal(count(course), 2);
    });
    await test('Organization, child, query, month and pagination paths stay distinct', async () => {
        const { api, calls } = await setup(() => undefined);
        const paths = [
            ['a', '/courses'], ['b', '/courses'], ['a', '/courses?status=archived'],
            ['a', '/my-children/one/attendance?month=2026-12'],
            ['a', '/my-children/two/attendance?month=2026-12'],
            ['a', '/my-children/one/attendance?month=2026-11'],
            ['a', '/my-examinations?page=1'], ['a', '/my-examinations?page=2']
        ];
        await Promise.all(paths.map(([org, route]) => api.workspaceRead(org, route)));
        const reads = calls.filter(call => call.method === 'GET');
        assert.equal(reads.length, paths.length);
        assert.equal(new Set(reads.map(call => call.route)).size, paths.length);
        assert.ok(reads.every(call => call.cache === 'no-store' && call.credentials === 'include'));
    });
    await test('Fresh option bypasses an identical pending request', async () => {
        const hold = deferred();
        const { api, count } = await setup(call => call.route === course ? hold.promise : undefined);
        const a = api.workspaceRead('a', '/courses');
        const b = api.workspaceRead('a', '/courses', { fresh: true });
        await tick();
        assert.equal(count(course), 2);
        hold.resolve(success({}));
        await Promise.all([a, b]);
    });
    await test('Guardian link checks never share pending results', async () => {
        const hold = deferred();
        const route = '/organizations/a/my-children';
        const { api, count } = await setup(call => call.route === route ? hold.promise : undefined);
        const a = api.workspaceRead('a', '/my-children');
        const b = api.workspaceRead('a', '/my-children');
        await tick();
        assert.equal(count(route), 2);
        hold.resolve(success({ children: [] }));
        await Promise.all([a, b]);
    });
    await test('Scope invalidation rejects delayed old results without disturbing new requests', async () => {
        const hold = deferred();
        let old = true;
        const { api, count } = await setup(call => call.route === course && old ? hold.promise : undefined);
        const first = api.workspaceRead('a', '/courses');
        const rejected = assert.rejects(first, /discarded/);
        await tick();
        api.invalidateWorkspaceReads();
        old = false;
        const next = await api.workspaceRead('a', '/courses');
        hold.resolve(success({ stale: true }));
        await rejected;
        assert.equal(next.route, course);
        assert.equal(count(course), 2);
    });
    await test('Old rejection cannot evict a newer pending request for the same key', async () => {
        const pool = createReadPool();
        const old = deferred();
        const next = deferred();
        const rejected = assert.rejects(pool.read('key', () => old.promise), /discarded/);
        await tick();
        pool.invalidate();
        let started = 0;
        const work = () => { started += 1; return next.promise; };
        const a = pool.read('key', work);
        old.reject(new Error('old'));
        await rejected;
        const b = pool.read('key', work);
        await tick();
        assert.equal(started, 1);
        next.resolve({ value: 1 });
        await Promise.all([a, b]);
    });
    await test('Failures are not cached and subsequent reads retry normally', async () => {
        let fail = true;
        const { api, count } = await setup(call => call.route === course && fail ? failure(500) : undefined);
        await assert.rejects(api.workspaceRead('a', '/courses'), { status: 500 });
        fail = false;
        await api.workspaceRead('a', '/courses');
        assert.equal(count(course), 2);
    });
    await test('Pending pool has a bounded number of tracked keys', async () => {
        const pool = createReadPool({ maxPending: 1 });
        const hold = deferred();
        let work = 0;
        const task = () => { work += 1; return hold.promise; };
        const reads = [pool.read('a', task), pool.read('a', task), pool.read('b', task), pool.read('b', task)];
        await tick();
        assert.equal(work, 3);
        hold.resolve({});
        await Promise.all(reads);
    });
    await test('Successful write invalidates pending reads and the next read reaches server', async () => {
        const hold = deferred();
        let first = true;
        const { api, calls, count } = await setup(call => {
            if (call.route === course && call.method === 'GET' && first) return hold.promise;
            return undefined;
        });
        const rejected = assert.rejects(api.workspaceRead('a', '/courses'), /discarded/);
        await tick();
        await api.workspaceWrite('a', '/courses', 'POST', { name: 'Test' });
        hold.resolve(success({ stale: true }));
        await rejected;
        first = false;
        await api.workspaceRead('a', '/courses');
        assert.equal(count('/auth/me'), 1);
        assert.equal(calls.filter(call => call.route === course && call.method === 'POST').length, 1);
        assert.equal(calls.filter(call => call.route === course && call.method === 'GET').length, 2);
    });
    await test('Reads started while a write is pending are invalidated at completion', async () => {
        const writeHold = deferred();
        const readHold = deferred();
        const { api } = await setup(call => call.route === course ? call.method === 'POST' ? writeHold.promise : readHold.promise : undefined);
        const write = api.workspaceWrite('a', '/courses', 'POST', {});
        await tick();
        const read = assert.rejects(api.workspaceRead('a', '/courses'), /discarded/);
        await tick();
        writeHold.resolve(success({}));
        await write;
        readHold.resolve(success({}));
        await read;
    });
    await test('Failed mutation still invalidates reads and is not replayed on 401', async () => {
        const hold = deferred();
        const { api, calls } = await setup(call => call.route === course ? call.method === 'POST' ? failure(401) : hold.promise : undefined);
        const rejected = assert.rejects(api.workspaceRead('a', '/courses'), /discarded/);
        await tick();
        await assert.rejects(api.workspaceWrite('a', '/courses', 'POST', {}), { status: 401 });
        hold.resolve(success({}));
        await rejected;
        assert.equal(calls.filter(call => call.route === course && call.method === 'POST').length, 1);
        assert.equal(calls.filter(call => call.route === '/auth/refresh').length, 0);
    });
    await test('Concurrent expired GETs use one token refresh and each retry once', async () => {
        const hold = deferred();
        const { api, calls, count } = await setup(call => {
            if (call.route === '/auth/refresh') return hold.promise;
            if (call.route.startsWith('/organizations/') && call.headers.Authorization === 'Bearer token-1') return failure(401);
            return undefined;
        });
        const reads = [api.workspaceRead('a', '/courses'), api.workspaceRead('a', '/batches')];
        await tick();
        assert.equal(count('/auth/refresh'), 1);
        hold.resolve(success({ tokens: { accessToken: 'token-2' } }));
        await Promise.all(reads);
        assert.equal(calls.filter(call => call.route.startsWith('/organizations/')).length, 4);
        assert.equal(count('/auth/refresh'), 1);
    });
    await test('A second GET 401 is propagated without a retry loop', async () => {
        const { api, count } = await setup(call => call.route === course ? failure(401) : undefined);
        await assert.rejects(api.workspaceRead('a', '/courses'), { status: 401 });
        assert.equal(count(course), 2);
        assert.equal(count('/auth/refresh'), 1);
    });
    await test('403 never triggers token refresh or retry', async () => {
        const { api, count } = await setup(call => call.route === course ? failure(403) : undefined);
        await assert.rejects(api.workspaceRead('a', '/courses'), { status: 403 });
        assert.equal(count(course), 1);
        assert.equal(count('/auth/refresh'), 0);
    });
    await test('Logout invalidates old data, blocks automatic refresh and clears credentials', async () => {
        const hold = deferred();
        const { api, count } = await setup(call => call.route === course ? hold.promise : undefined);
        const read = assert.rejects(api.workspaceRead('a', '/courses'), /discarded/);
        await tick();
        await api.logout();
        hold.resolve(success({ private: 'old' }));
        await read;
        await assert.rejects(api.workspaceRead('a', '/courses'), { status: 401 });
        assert.equal(count('/auth/refresh'), 0);
        assert.equal(count(course), 1);
    });
    await test('Logout waits for an already dispatched refresh before changing cookies', async () => {
        const hold = deferred();
        const { api, calls, count } = await setup(call => call.route === '/auth/refresh' ? hold.promise : call.route === course ? failure(401) : undefined);
        const read = assert.rejects(api.workspaceRead('a', '/courses'), /discarded/);
        await tick();
        assert.equal(count('/auth/refresh'), 1);
        const logout = api.logout();
        await tick();
        assert.equal(count('/auth/logout'), 0);
        hold.resolve(success({ tokens: { accessToken: 'old-refresh' } }));
        await logout;
        await read;
        assert.ok(calls.findIndex(call => call.route === '/auth/refresh') < calls.findIndex(call => call.route === '/auth/logout'));
        await assert.rejects(api.workspaceRead('a', '/courses'), { status: 401 });
    });
    await test('Account switch cannot share same-path pending data or old access token', async () => {
        const hold = deferred();
        const { api, calls } = await setup(call => call.route === course && call.headers.Authorization === 'Bearer token-1' ? hold.promise : undefined);
        const old = assert.rejects(api.workspaceRead('a', '/courses'), /discarded/);
        await tick();
        await api.login('second@example.invalid', 'test-only');
        await api.workspaceRead('a', '/courses');
        hold.resolve(success({ private: 'old' }));
        await old;
        assert.deepEqual(calls.filter(call => call.route === course).map(call => call.headers.Authorization), ['Bearer token-1', 'Bearer token-2']);
    });
    await test('Late old-session 401 cannot refresh or sign out the new session', async () => {
        const hold = deferred();
        const { api, count } = await setup(call => call.route === course && call.headers.Authorization === 'Bearer token-1' ? hold.promise : undefined);
        const old = assert.rejects(api.workspaceRead('a', '/courses'), error => /discarded/.test(error.message) && error.status !== 401);
        await tick();
        await api.login('second@example.invalid', 'test-only');
        hold.resolve(failure(401));
        await old;
        await api.workspaceRead('a', '/courses');
        assert.equal(count('/auth/refresh'), 0);
    });
    await test('Session switch during write preflight prevents old write dispatch', async () => {
        const hold = deferred();
        const { api, calls } = await setup(call => call.route === '/auth/me' ? hold.promise : undefined);
        const old = assert.rejects(api.workspaceWrite('a', '/courses', 'POST', {}), /discarded/);
        await tick();
        await api.login('second@example.invalid', 'test-only');
        hold.resolve(success({ user: {} }));
        await old;
        assert.equal(calls.filter(call => call.route === course && call.method === 'POST').length, 0);
    });
    await test('Session restore shares refresh but performs separate fresh identity checks', async () => {
        const { api, count } = await setup(() => undefined, { signedIn: false });
        await Promise.all([api.restoreSession(), api.restoreSession()]);
        assert.equal(count('/auth/refresh'), 1);
        assert.equal(count('/auth/me'), 2);
    });
    await test('Workspace switch during token refresh prevents retry of old path', async () => {
        const hold = deferred();
        const { api, count } = await setup(call => call.route === '/auth/refresh' ? hold.promise : call.route === course ? failure(401) : undefined);
        const old = assert.rejects(api.workspaceRead('a', '/courses'), /discarded/);
        await tick();
        assert.equal(count('/auth/refresh'), 1);
        api.invalidateWorkspaceReads();
        hold.resolve(success({ tokens: { accessToken: 'new-token' } }));
        await old;
        assert.equal(count(course), 1);
        await api.workspaceRead('b', '/courses');
    });
    await test('Failed server logout still closes local session, no silent refresh', async () => {
        const { api, count } = await setup(call => call.route === '/auth/logout' ? failure(503) : undefined);
        await assert.rejects(api.logout(), { status: 503 });
        await assert.rejects(api.workspaceRead('a', '/courses'), { status: 401 });
        assert.equal(count('/auth/refresh'), 0);
    });
    await test('Successful password reset closes local session', async () => {
        const { api, count } = await setup(() => undefined);
        await api.resetAccountPassword({ code: 'test-only' });
        await assert.rejects(api.workspaceRead('a', '/courses'), { status: 401 });
        assert.equal(count('/auth/refresh'), 0);
    });
    await test('Login waits for old refresh and subsequent reads use only new token', async () => {
        const hold = deferred();
        const { api, calls, count } = await setup(call => call.route === '/auth/refresh' ? hold.promise : call.route === course && call.headers.Authorization === 'Bearer token-1' ? failure(401) : undefined);
        const old = assert.rejects(api.workspaceRead('a', '/courses'), /discarded/);
        await tick();
        const login = api.login('second@example.invalid', 'test-only');
        await tick();
        assert.equal(count('/auth/login'), 1);
        hold.resolve(success({ tokens: { accessToken: 'old-refresh' } }));
        await login;
        await old;
        await api.workspaceRead('a', '/courses');
        assert.equal(calls.filter(call => call.route === course).at(-1).headers.Authorization, 'Bearer token-2');
    });
    await test('Parallel reads preserve ordering and wait for every failure; prioritize 401', async () => {
        const hold = deferred();
        let settled = false;
        const expired = Object.assign(new Error('expired'), { status: 401 });
        const pending = settleReads([Promise.reject(new Error('other')), hold.promise]);
        const rejection = assert.rejects(pending, { status: 401 }).then(() => { settled = true; });
        await tick();
        assert.equal(settled, false);
        hold.reject(expired);
        await rejection;
        assert.deepEqual(await settleReads([Promise.resolve(3), Promise.resolve(1)]), [3, 1]);
    });
    console.log(`${passed} request-cache and session security tests passed.`);
})().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
