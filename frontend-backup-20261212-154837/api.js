const BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000/api/v1';
let accessToken = null;
let refreshPromise = null;

async function request(path, { method = 'GET', body, token } = {}) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`;

    const response = await fetch(`${BASE}${path}`, {
        method, headers, credentials: 'include', cache: 'no-store',
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || !result?.success) {
        const error = new Error(result?.message || `Request failed (${response.status})`);
        error.status = response.status;
        throw error;
    }
    return result.data;
}

function refreshAccess() {
    if (!refreshPromise) {
        refreshPromise = request('/auth/refresh', { method: 'POST' })
            .then(data => {
                accessToken = data.tokens.accessToken;
                return accessToken;
            })
            .catch(error => {
                accessToken = null;
                if (error.status === 400) error.status = 401;
                throw error;
            })
            .finally(() => { refreshPromise = null; });
    }
    return refreshPromise;
}

async function authorized(path) {
    const token = accessToken || await refreshAccess();
    try {
        return await request(path, { token });
    } catch (error) {
        if (error.status !== 401) throw error;
        const replacement = accessToken && accessToken !== token
            ? accessToken : await refreshAccess();
        return request(path, { token: replacement });
    }
}

export async function login(email, password) {
    const data = await request('/auth/login', {
        method: 'POST', body: { email, password },
    });
    accessToken = data.tokens.accessToken;
    return data.user;
}

export async function restoreSession() {
    try {
        await refreshAccess();
        return (await authorized('/auth/me')).user;
    } catch (error) {
        if ([400, 401].includes(error.status)) return null;
        throw error;
    }
}

export async function logout() {
    try {
        await request('/auth/logout', { method: 'POST' });
    } catch (error) {
        if (![400, 401].includes(error.status)) throw error;
    }
    accessToken = null;
}

export async function listOrganizations() {
    return (await authorized('/organizations')).organizations;
}

export function getOrganization(id) {
    return authorized(`/organizations/${encodeURIComponent(id)}`);
}

// Authenticated read-only requests within a selected organization.

export function readWorkspace(id, path) {

    return authorized(
        `/organizations/${encodeURIComponent(id)}${path}`
    );

}

export const workspaceRead = (id, path) =>
    authorized(
        `/organizations/${encodeURIComponent(id)}${path}`
    );

export const registerAccount = body =>
    request('/auth/register', {
        method: 'POST',
        body
    });

export const listInvitations = async () =>
    (await authorized('/organizations/invitations')).invitations;

async function authenticatedPost(path, body) {
    await authorized('/auth/me');

    return request(path, {
        method: 'POST',
        body,
        token: accessToken
    });
}

export const acceptWorkspaceInvite = id =>
    authenticatedPost(
        `/organizations/invitations/${encodeURIComponent(id)}/accept`
    );

export const createWorkspace = body =>
    authenticatedPost('/organizations', body);