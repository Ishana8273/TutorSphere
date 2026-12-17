'use strict';

const routes = require('./route-contract.json');

// Restrict fixture HTTP calls to the archived relative API route contract.
const entries = [];
for (const [prefix, list] of [
    ['/organizations', routes.organizationRoutes],
    ['/auth', routes.authRoutes]
]) {
    for (const route of list) {
        const parts = (route.path === '/' ? '' : route.path).split('/');
        const pattern = parts.map(part => part.startsWith(':')
            ? '[a-fA-F0-9]{24}'
            : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('/');
        entries.push({ method: route.method, path: new RegExp('^' + prefix + pattern + '$') });
    }
}

function contractRoute(method, route) {
    if (typeof route !== 'string' || route.includes('#')) return false;
    const pathname = route.split('?')[0];
    return entries.some(e => e.method === method && e.path.test(pathname));
}

module.exports = { contractRoute };
