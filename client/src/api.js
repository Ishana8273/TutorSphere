import { createReadPool } from './readPool.js';

const BASE = (
    import.meta.env?.VITE_API_URL ||
    'http://localhost:5000/api/v1'
).replace(/\/+$/, '');
let accessToken = null;
let refreshPromise = null;
let sessionRevision = 0;
let canRefresh = true;
let cookieQueue = Promise.resolve();
const readPool = createReadPool();

// Discard pending workspace reads when role, child, tenant or data changes.
export function invalidateWorkspaceReads() {
    readPool.invalidate();
}

// Session transitions are stronger than a workspace invalidation.
export function clearClientSession() {
    sessionRevision += 1;
    accessToken = null;
    refreshPromise = null;
    canRefresh = false;
    invalidateWorkspaceReads();
}

function assertSession(expected) {
    if (sessionRevision !== expected) {
        throw new Error('Request discarded because the account session changed.');
    }
}

function sessionExpired() {
    const error = new Error('Session expired. Please sign in again.');
    error.status = 401;
    return error;
}

// Order cookie-changing requests, so a late refresh cannot overwrite logout
// or the cookie of a newer login. A failed request must not block the queue.
function cookieOperation(task) {
    const operation = cookieQueue.then(task);
    cookieQueue = operation.catch(() => {});
    return operation;
}

async function request(path, {
    method = 'GET',
    body,
    token
} = {}) {
    const headers = {};

    if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
    }

    if (token) {
        headers.Authorization = `Bearer ${token}`;
    }

    const options = {
        method,
        headers,
        credentials: 'include',
        cache: 'no-store'
    };

    if (body !== undefined) {
        options.body = JSON.stringify(body);
    }

    let response;

    try {
        response = await fetch(`${BASE}${path}`, options);
    } catch {
        throw new Error(
            `Cannot reach API at ${BASE}. Check the backend and CORS.`
        );
    }

    const result = await response.json().catch(() => null);

    if (response.ok && result === null) {
        throw new Error('API returned non-JSON data. Check VITE_API_URL.');
    }
    if (!response.ok || !result?.success) {
        const error = new Error(result?.message || `Request failed (${response.status})`);
        error.status = response.status;
        throw error;
    }
    return result.data;
}

function refreshAccess(expected = sessionRevision) {
    assertSession(expected);
    if (!canRefresh) return Promise.reject(sessionExpired());
    if (!refreshPromise) {
        const flight = cookieOperation(async () => {
            assertSession(expected);
            try {
                const data = await request('/auth/refresh', { method: 'POST' });
                assertSession(expected);
                accessToken = data.tokens.accessToken;
                return accessToken;
            } catch (error) {
                assertSession(expected);
                accessToken = null;
                if (error.status === 400) error.status = 401;
                throw error;
            }
        });
        refreshPromise = flight;
        const release = () => {
            if (refreshPromise === flight) refreshPromise = null;
        };
        flight.then(release, release);
    }
    return refreshPromise;
}

async function authorizedNetwork(path, expected, assertScope) {
    assertScope();
    assertSession(expected);
    if (!canRefresh) throw sessionExpired();
    const token = accessToken || (await refreshAccess(expected));
    assertScope();
    assertSession(expected);
    try {
        const result = await request(path, { token });
        assertScope();
        assertSession(expected);
        return result;
    } catch (error) {
        assertScope();
        assertSession(expected);
        if (error.status !== 401) throw error;
        const replacement = accessToken && accessToken !== token
            ? accessToken
            : await refreshAccess(expected);
        assertScope();
        assertSession(expected);
        try {
            const result = await request(path, { token: replacement });
            assertScope();
            assertSession(expected);
            return result;
        } catch (retryError) {
            assertScope();
            assertSession(expected);
            throw retryError;
        }
    }
}

function authorized(path, { fresh = false } = {}) {
    const expected = sessionRevision;
    // Identity and guardian-link checks must always reach the server.
    const securityCheck = path === '/auth/me' || /\/my-children(?:\?|$)/.test(path);
    return readPool.read(
        path,
        assertScope => authorizedNetwork(path, expected, assertScope),
        { fresh: fresh || securityCheck }
    );
}

export async function login(email, password) {
    clearClientSession();
    const expected = sessionRevision;
    return cookieOperation(async () => {
        assertSession(expected);
        const data = await request('/auth/login', {
            method: 'POST',
            body: { email, password }
        });
        assertSession(expected);
        accessToken = data.tokens.accessToken;
        canRefresh = true;
        return data.user;
    });
}

export async function restoreSession() {
    const expected = sessionRevision;
    try {
        await refreshAccess(expected);
        assertSession(expected);
        return (await authorized('/auth/me', { fresh: true })).user;
    } catch (error) {
        assertSession(expected);
        if ([400, 401].includes(error.status)) return null;
        throw error;
    }
}

export async function logout() {
    clearClientSession();
    const expected = sessionRevision;
    return cookieOperation(async () => {
        assertSession(expected);
        try {
            await request('/auth/logout', { method: 'POST' });
        } catch (error) {
            assertSession(expected);
            if (![400, 401].includes(error.status)) throw error;
        }
        assertSession(expected);
    });
}

export async function listOrganizations() {
    return (await authorized('/organizations')).organizations;
}

export function getOrganization(id) {
    return authorized(`/organizations/${encodeURIComponent(id)}`);
}

// Organization and onboarding APIs.
export const workspaceRead = (id, path, options) => authorized(`/organizations/${encodeURIComponent(id)}${path}`, options);
export const registerAccount = body => request('/auth/register', {
    method: 'POST',
    body
});
export const listInvitations = async () => (await authorized('/organizations/invitations')).invitations;

async function authenticatedWrite(path, method, body) {
    const expected = sessionRevision;
    invalidateWorkspaceReads();
    try {
        // Always perform a fresh identity check. Never share or replay writes.
        await authorized('/auth/me', { fresh: true });
        assertSession(expected);
        const result = await request(path, { method, body, token: accessToken });
        assertSession(expected);
        return result;
    } catch (error) {
        assertSession(expected);
        throw error;
    } finally {
        // Even a lost response can mean the server committed a mutation.
        if (sessionRevision === expected) invalidateWorkspaceReads();
    }
}

function authenticatedPost(path, body) {
    return authenticatedWrite(path, 'POST', body);
}
export const acceptWorkspaceInvite = id => authenticatedPost(`/organizations/invitations/${encodeURIComponent(id)}/accept`);
export const createWorkspace = body => authenticatedPost('/organizations', body);

// All writes are explicit. Refresh before sending, never replay a write automatically.

export async function workspaceWrite(id, path, method, body) {
    if (!['POST', 'PATCH'].includes(method)) {
        throw new Error('Unsupported write method.');
    }

    return authenticatedWrite(`/organizations/${encodeURIComponent(id)}${path}`, method, body);
}
export const readWorkspace = workspaceRead;


// Email verification and resend (public endpoints).

export function verifyAccount(body) {
    return request('/auth/verify-email', {
        method: 'POST',
        body
    });
}

export function resendAccountVerification(body) {
    return request('/auth/resend-verification', {
        method: 'POST',
        body
    });
}


// Public password recovery endpoints. Never automatically replay a reset.
export function requestPasswordReset(body) {
    return request('/auth/forgot-password', {
        method: 'POST',
        body
    });
}

export async function resetAccountPassword(body) {
    const expected = sessionRevision;
    return cookieOperation(async () => {
        assertSession(expected);
        const result = await request('/auth/reset-password', { method: 'POST', body });
        assertSession(expected);
        clearClientSession();
        return result;
    });
}

// Personal profiles are independent of organization membership.
export function getMyProfile() {
    return authorized('/auth/profile');
}

export async function saveMyRoleProfile(role, body) {
    return authenticatedWrite(`/auth/profile/${encodeURIComponent(role)}`, 'PATCH', body);
}


// Add a declared account role; organization permissions remain separate.
export function addMyAccountRole(body) {
    return authenticatedPost('/auth/roles', body);
}

