'use strict';

const { PORT, HOST, ORIGIN, requireSafe } = require('./isolation.cjs');
const { contractRoute } = require('./contract.cjs');

const COOKIE = 'tutorsphere_refresh';
const BASE = `http://${HOST}:${PORT}/api/v1`;
const PRIVATE = /^(password|passwordHash|refreshToken|refreshTokenHash|tokenFamily|authVersion|verificationCodeHash|verificationAttempts|passwordResetCodeHash|passwordResetIssueId|passwordResetAttempts)$/i;

function assertNoSecrets(value) {
    if (!value || typeof value !== 'object') return;
    for (const [key, item] of Object.entries(value)) {
        requireSafe(!PRIVATE.test(key), 'API exposed a private credential field.');
        assertNoSecrets(item);
    }
}

function parseCookie(lines) {
    for (const line of lines) {
        const [pair, ...attributes] = line.split(';').map(x => x.trim());
        if (!pair.startsWith(COOKIE + '=')) continue;
        return {
            value: pair.slice(COOKIE.length + 1),
            attributes: attributes.map(x => x.toLowerCase())
        };
    }
    return null;
}

function assertRefreshCookie(cookie) {
    requireSafe(cookie?.value && cookie.attributes.includes('httponly') &&
        cookie.attributes.includes('samesite=strict') &&
        cookie.attributes.includes('path=/api/v1/auth'),
        'Refresh cookie missing or has unexpected security attributes.');
}

class Client {
    constructor() {
        this.access = '';
        this.cookie = '';
    }

    async request(method, route, expected, body, options = {}) {
        requireSafe(contractRoute(method, route),
            'Request is outside the archived API route contract.');
        const headers = {
            Accept: 'application/json',
            Origin: options.origin ?? ORIGIN
        };
        if (this.access) headers.Authorization = 'Bearer ' + this.access;
        // This is a Node HTTP client, not a browser cookie implementation.
        const cookie = options.cookie ?? this.cookie;
        if (cookie && route.startsWith('/auth/')) {
            headers.Cookie = COOKIE + '=' + cookie;
        }
        if (body !== undefined) headers['Content-Type'] = 'application/json';
        let response;
        try {
            response = await fetch(BASE + route, {
                method,
                headers,
                body: body === undefined ? undefined : JSON.stringify(body),
                redirect: 'error',
                signal: AbortSignal.timeout(30000)
            });
        } catch {
            requireSafe(false, 'HTTP request failed or timed out. Do not retry a mutation automatically.');
        }
        const codes = Array.isArray(expected) ? expected : [expected];
        requireSafe(codes.includes(response.status),
            `Expected HTTP ${codes.join('/')}, received ${response.status}.`);
        const parsedCookie = parseCookie(response.headers.getSetCookie());
        if (parsedCookie && options.origin === undefined) {
            this.cookie = parsedCookie.value;
        }
        let result;
        try {
            result = await response.json();
        } catch {
            requireSafe(false, 'API did not return valid JSON.');
        }
        requireSafe(result?.success === (response.status < 400),
            'API success flag disagrees with status.');
        assertNoSecrets(result);
        if (options.noStore) {
            requireSafe(response.headers.get('cache-control')?.includes('no-store'),
                'Sensitive response missing Cache-Control: no-store.');
        }
        return { data: result.data, cookie: parsedCookie, status: response.status };
    }

    async login(email, password) {
        const { data, cookie } = await this.request(
            'POST', '/auth/login', 200, { email, password });
        assertRefreshCookie(cookie);
        this.setAccess(data);
        return data;
    }

    async refresh() {
        const { data, cookie } = await this.request('POST', '/auth/refresh', 200);
        assertRefreshCookie(cookie);
        this.setAccess(data);
        return data;
    }

    setAccess(data) {
        requireSafe(typeof data?.tokens?.accessToken === 'string' &&
            data.tokens.accessToken.split('.').length === 3,
            'API did not return an access token.');
        this.access = data.tokens.accessToken;
    }
}

module.exports = { Client, parseCookie, assertNoSecrets, assertRefreshCookie };
