'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const http = require('node:http');

const PORT = 5099;
const HOST = '127.0.0.1';
const ORIGIN = 'http://localhost:5173';
const ROOT = path.resolve(__dirname, '../..');
const SERVER = path.join(ROOT, 'server');

class AuditError extends Error {}

function requireSafe(condition, message) {
    if (!condition) throw new AuditError(message);
}

// Require an explicit disposable database name, not a default database.
function databaseName(uri) {
    const match = /^mongodb(?:\+srv)?:\/\/[^/\s]+\/(tutorsphere_test_[a-z0-9_]{1,40})(?:\?([^#\s]*))?$/.exec(uri);
    requireSafe(match, 'URI must explicitly name a tutorsphere_test_ database.');
    const allowed = new Set([
        'retrywrites', 'w', 'appname', 'authsource',
        'replicaset', 'tls', 'ssl', 'authmechanism', 'readpreference'
    ]);
    for (const [key, value] of new URLSearchParams(match[2])) {
        requireSafe(allowed.has(key.toLowerCase()),
            'Unsupported URI option: use standard secure test connection options.');
        if (['tls', 'ssl'].includes(key.toLowerCase())) {
            requireSafe(value.toLowerCase() === 'true',
                'Explicitly disabling TLS is not permitted.');
        }
    }
    return match[1];
}

function readPrivateUri(filename, root = ROOT) {
    requireSafe(filename, 'Set TS_INTEGRATION_URI_FILE to a private file outside the project.');
    const real = fs.realpathSync(filename);
    const relative = path.relative(fs.realpathSync(root), real);
    requireSafe(path.isAbsolute(relative) || relative === '..' ||
        relative.startsWith('..' + path.sep),
        'The URI file must be outside the project directory.');
    const uri = fs.readFileSync(real, 'utf8').trim();
    databaseName(uri);
    return uri;
}

function isolatedEnvironment(uri, smtp = {}) {
    databaseName(uri);
    // Do not inherit the ordinary application credentials or token secrets.
    const env = {};
    for (const key of [
        'PATH', 'Path', 'SystemRoot', 'SYSTEMROOT', 'WINDIR',
        'TEMP', 'TMP', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA',
        'NODE_EXTRA_CA_CERTS'
    ]) {
        if (process.env[key]) env[key] = process.env[key];
    }
    for (const key of [
        'SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS',
        'SMTP_FROM', 'SMTP_SECURE'
    ]) {
        if (smtp[key]) env[key] = smtp[key];
    }
    return {
        ...env,
        MONGODB_URI: uri,
        NODE_ENV: 'development',
        CLIENT_ORIGIN: ORIGIN,
        PORT: String(PORT),
        ACCESS_TOKEN_SECRET: crypto.randomBytes(48).toString('hex'),
        REFRESH_TOKEN_SECRET: crypto.randomBytes(48).toString('hex'),
        EMAIL_OTP_SECRET: crypto.randomBytes(32).toString('hex'),
        ACCESS_TOKEN_EXPIRES_IN: '30m',
        REFRESH_TOKEN_EXPIRES_IN: '1d'
    };
}

function checkRoles(status, dbName) {
    const roles = status?.authInfo?.authenticatedUserRoles;
    requireSafe(Array.isArray(roles) && roles.length === 1 &&
        roles[0].role === 'readWrite' && roles[0].db === dbName,
        'Test DB user must have only readWrite on the named test database.');
}

async function runChild() {
    const send = message => process.send?.(message);
    process.on('disconnect', () => process.exit(0));
    try {
        const uri = process.env.MONGODB_URI;
        const name = databaseName(uri);
        const mongoose = require(path.join(SERVER, 'node_modules', 'mongoose'));
        const probe = new mongoose.mongo.MongoClient(uri, {
            serverSelectionTimeoutMS: 12000
        });
        try {
            await probe.connect();
            const db = probe.db(name);
            const status = await db.command({ connectionStatus: 1 });
            checkRoles(status, name);
            const collections = await db.listCollections({}, {
                nameOnly: true
            }).toArray();
            requireSafe(collections.length === 0,
                'Test database is not empty. Use a new database and restricted user.');
            const hello = await db.command({ hello: 1 });
            requireSafe(hello.setName || hello.msg === 'isdbgrid',
                'MongoDB replica set or sharded cluster required for transactions.');
        } finally {
            await probe.close();
        }

        // Run the real server entrypoint, but guard database connection and bind.
        const originalConnect = mongoose.connect.bind(mongoose);
        let connected = false;
        mongoose.connect = async (requestedUri, options = {}) => {
            requireSafe(requestedUri === uri &&
                (!options.dbName || options.dbName === name),
                'Server attempted a non-test database connection.');
            const result = await originalConnect(uri, {
                ...options,
                dbName: name
            });
            requireSafe(mongoose.connection.name === name,
                'Connected database does not match the isolated database.');
            connected = true;
            return result;
        };

        const originalListen = http.Server.prototype.listen;
        http.Server.prototype.listen = function (port, ...args) {
            requireSafe(connected && mongoose.connection.name === name &&
                Number(port) === PORT, 'Server attempted an unsafe bind.');
            const callback = args.find(arg => typeof arg === 'function');
            this.once('error', () => send({ error: 'Test port unavailable.' }));
            this.once('listening', async () => {
                try {
                    // Wait for normal model initialization before HTTP fixtures.
                    await Promise.all(Object.values(mongoose.models)
                        .map(model => model.init()));
                    send({ ready: true });
                } catch {
                    send({ error: 'Test database model initialization failed.' });
                }
            });
            return originalListen.call(this, PORT, HOST, callback);
        };
        // The application normally reads server/.env. The test child already
        // has a minimal explicit environment; prevent a second config load.
        const dotenv = require(path.join(SERVER, 'node_modules', 'dotenv'));
        dotenv.config = () => ({ parsed: {} });
        process.chdir(SERVER);
        require(path.join(SERVER, 'server.js'));
    } catch (error) {
        send({ error: error instanceof AuditError ? error.message :
            'Test server preflight/startup failed. Check dependencies, network and test credentials.' });
    }
}

module.exports = {
    PORT, HOST, ORIGIN, ROOT, SERVER, AuditError, requireSafe,
    databaseName, readPrivateUri, isolatedEnvironment, checkRoles, runChild
};
