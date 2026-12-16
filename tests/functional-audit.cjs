const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const contract = require('../audit/route-contract.json');

// Static inspection only. No application imports, network, database or secrets.
function parseRoutes(source) {
    const clean = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    return Array.from(clean.matchAll(/router\.(get|post|patch|put|delete)\(\s*(['"])(.*?)\2\s*,([\s\S]*?)\);/g), match => {
        const args = match[4];
        const tokens = args.match(/\b\w+\b/g) || [];
        const roles = args.match(/authorizeOrganizationRoles\((.*?)\)/s);
        return {
            method: match[1].toUpperCase(),
            path: match[3],
            handler: tokens.at(-1),
            roles: roles ? Array.from(roles[1].matchAll(/['"]([^'"]+)['"]/g), item => item[1]) : [],
            tokens
        };
    });
}

function compare(actual, expected) {
    const failures = [];
    const key = route => `${route.method} ${route.path}`;
    const lookup = new Map();
    for (const route of actual) {
        if (lookup.has(key(route))) failures.push(`Duplicate route: ${key(route)}`);
        lookup.set(key(route), route);
    }
    for (const item of expected) {
        const found = lookup.get(key(item));
        if (!found) {
            failures.push(`Missing route: ${key(item)}`);
            continue;
        }
        const { tokens } = found;
        const beforeHandler = guard => tokens.includes(guard) && tokens.indexOf(guard) < tokens.length - 1;
        if (item.handler && found.handler !== item.handler) failures.push(`Handler mismatch: ${key(item)}`);
        if (item.authentication && !beforeHandler('authenticateUser')) failures.push(`Missing authentication: ${key(item)}`);
        if (item.tenant && (!beforeHandler('requireTenant') || tokens.indexOf('authenticateUser') > tokens.indexOf('requireTenant'))) failures.push(`Tenant guard missing or misplaced: ${key(item)}`);
        if (item.trustedOrigin && !beforeHandler('requireTrustedOrigin')) failures.push(`Missing origin guard: ${key(item)}`);
        if (item.roles.length && (!beforeHandler('authorizeOrganizationRoles') || tokens.indexOf('requireTenant') > tokens.indexOf('authorizeOrganizationRoles') || [...found.roles].sort().join(',') !== [...item.roles].sort().join(','))) failures.push(`Role guard mismatch: ${key(item)}`);
        for (const guard of item.extraGuards) {
            if (!beforeHandler(guard)) failures.push(`Missing ${guard}: ${key(item)}`);
        }
    }
    return failures;
}

function selfTest() {
    const wanted = [{ method: 'GET', path: '/:organizationId/members', handler: 'getMembers', authentication: true, tenant: true, trustedOrigin: false, roles: ['admin'], extraGuards: [] }];
    const good = 'router.get("/:organizationId/members", authenticateUser, requireTenant, authorizeOrganizationRoles("admin"), getMembers);';
    const checks = [
        ['valid contract', good, 0],
        ['missing route', '', 1],
        ['duplicate route', good + '\n' + good, 1],
        ['missing auth', good.replace('authenticateUser, ', ''), 1],
        ['missing tenant', good.replace('requireTenant, ', ''), 1],
        ['role broadened', good.replace('"admin"', '"admin", "tutor"'), 1],
        ['guard order', good.replace('authenticateUser, requireTenant', 'requireTenant, authenticateUser'), 1],
        ['wrong handler', good.replace('getMembers', 'otherHandler'), 1]
    ];
    for (const [name, source, count] of checks) {
        const errors = compare(parseRoutes(source), wanted);
        assert.ok(count ? errors.length >= count : errors.length === 0, name);
        console.log(`PASS ${name}`);
    }
    console.log(`${checks.length} audit-runner self-tests passed.`);
}

function run(root) {
    const failures = [];
    const warnings = [];
    const check = relative => {
        const file = path.join(root, relative);
        if (!fs.existsSync(file)) {
            failures.push(`Missing file: ${relative}`);
            return null;
        }
        return file;
    };
    for (const [folder, names] of Object.entries({ models: contract.models, controllers: contract.controllers, validators: contract.validators, middleware: contract.middleware })) {
        for (const name of names) check(`server/${folder}/${name}.js`);
    }
    for (const [routeName, expected] of [['organizationRoutes', contract.organizationRoutes], ['authRoutes', contract.authRoutes]]) {
        const file = check(`server/routes/${routeName}.js`);
        if (!file) continue;
        const actual = parseRoutes(fs.readFileSync(file, 'utf8'));
        const errors = compare(actual, expected);
        failures.push(...errors.map(error => `${routeName}: ${error}`));
        const keys = new Set(expected.map(item => `${item.method} ${item.path}`));
        const extras = actual.filter(item => !keys.has(`${item.method} ${item.path}`));
        if (extras.length) warnings.push(`${routeName}: ${extras.length} extra route(s) need manual contract review.`);
        console.log(`${routeName}: ${actual.length} recognized declarations; ${expected.length} expected.`);
    }
    const startup = check('server/server.js');
    if (startup) {
        const source = fs.readFileSync(startup, 'utf8');
        for (const prefix of ['/api/v1/auth', '/api/v1/organizations']) {
            if (!source.includes(prefix)) warnings.push(`Startup mount ${prefix} not found as a literal; inspect manually.`);
        }
    }
    for (const name of ['App.jsx', 'AcademicWorkspace.jsx', 'api.js', 'readPool.js']) check(`client/src/${name}`);
    let checked = 0;
    function scan(dir) {
        if (!fs.existsSync(dir)) return;
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const file = path.join(dir, entry.name);
            if (entry.isDirectory()) {
                if (!['node_modules', '.git', 'dist', 'coverage'].includes(entry.name)) scan(file);
                continue;
            }
            if (!entry.isFile() || !/\.(?:js|cjs)$/.test(entry.name)) continue;
            const relative = path.relative(root, file);
            const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
            checked++;
            if (result.status !== 0) failures.push(`Syntax check failed: ${relative}`);
            const source = fs.readFileSync(file, 'utf8');
            for (const item of source.matchAll(/\brequire\(\s*(['"])(\.{1,2}\/[^'"\n]+)\1\s*\)/g)) {
                const target = path.resolve(path.dirname(file), item[2]);
                if (![target, `${target}.js`, `${target}.cjs`, `${target}.json`, path.join(target, 'index.js')].some(candidate => fs.existsSync(candidate) && fs.statSync(candidate).isFile())) {
                    failures.push(`Unresolved relative require in ${relative}: ${item[2]}`);
                }
            }
        }
    }
    for (const dir of ['controllers', 'models', 'routes', 'middleware', 'validators', 'utils', 'config']) scan(path.join(root, 'server', dir));
    if (startup) {
        checked++;
        if (spawnSync(process.execPath, ['--check', startup]).status !== 0) failures.push('Syntax check failed: server/server.js');
    }
    console.log(`Checked syntax of ${checked} server JavaScript files.`);
    for (const warning of warnings) console.log(`REVIEW ${warning}`);
    for (const failure of [...new Set(failures)]) console.log(`FAIL ${failure}`);
    console.log(`${new Set(failures).size} static contract issue(s); ${warnings.length} review item(s).`);
    console.log('Static declarations are not proof of runtime authorization. Run live integration tests separately.');
    if (failures.length) process.exitCode = 1;
}

if (require.main === module) {
    if (process.argv.includes('--self-test')) selfTest();
    else run(path.resolve(__dirname, '..'));
}
module.exports = { parseRoutes, compare };
