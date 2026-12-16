const BASE = (
    import.meta.env?.VITE_API_URL ||
    'http://localhost:5000/api/v1'
).replace(/\/+$/, '');
let accessToken = null;
let refreshPromise = null;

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

function refreshAccess() {
    if (!refreshPromise) {
        refreshPromise = request('/auth/refresh', {
            method: 'POST'
        }).then(data => {
            accessToken = data.tokens.accessToken;
            return accessToken;
        }).catch(error => {
            accessToken = null;
            if (error.status === 400) error.status = 401;
            throw error;
        }).finally(() => {
            refreshPromise = null;
        });
    }
    return refreshPromise;
}

async function authorized(path) {
    const token = accessToken || (await refreshAccess());
    try {
        return await request(path, {
            token
        });
    } catch (error) {
        if (error.status !== 401) throw error;
        const replacement = accessToken && accessToken !== token ? accessToken : await refreshAccess();
        return request(path, {
            token: replacement
        });
    }
}

export async function login(email, password) {
    const data = await request('/auth/login', {
        method: 'POST',
        body: {
            email,
            password
        }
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
        await request('/auth/logout', {
            method: 'POST'
        });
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

// Organization and onboarding APIs.
export const workspaceRead = (id, path) => authorized(`/organizations/${encodeURIComponent(id)}${path}`);
export const registerAccount = body => request('/auth/register', {
    method: 'POST',
    body
});
export const listInvitations = async () => (await authorized('/organizations/invitations')).invitations;

async function authenticatedPost(path, body) {
    // Refresh/check session before a write. Never automatically replay a write.
    await authorized('/auth/me');
    return request(path, {
        method: 'POST',
        body,
        token: accessToken
    });
}
export const acceptWorkspaceInvite = id => authenticatedPost(`/organizations/invitations/${encodeURIComponent(id)}/accept`);
export const createWorkspace = body => authenticatedPost('/organizations', body);

// All writes are explicit. Refresh before sending, never replay a write automatically.

export async function workspaceWrite(id, path, method, body) {
    if (!['POST', 'PATCH'].includes(method)) {
        throw new Error('Unsupported write method.');
    }

    await authorized('/auth/me');
    return request(`/organizations/${encodeURIComponent(id)}${path}`, {
        method,
        body,
        token: accessToken
    });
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
    const result = await request('/auth/reset-password', {
        method: 'POST',
        body
    });

    accessToken = null;
    return result;
}


// Personal profiles are independent of organization membership.
export function getMyProfile() {
    return authorized('/auth/profile');
}

export async function saveMyRoleProfile(role, body) {
    await authorized('/auth/me');
    return request(`/auth/profile/${encodeURIComponent(role)}`, {
        method: 'PATCH',
        body,
        token: accessToken
    });
}


// Add a declared account role; organization permissions remain separate.
export function addMyAccountRole(body) {
    return authenticatedPost('/auth/roles', body);
}
