'use strict';

const fs = require('node:fs');
const path = require('node:path');

function replaceOnce(source, original, replacement, label) {
    if (source.includes(replacement)) return source;
    const first = source.indexOf(original);
    if (first < 0 || source.indexOf(original, first + original.length) >= 0) {
        throw new Error('Baseline anchor missing or ambiguous: ' + label);
    }
    return source.slice(0, first) + replacement + source.slice(first + original.length);
}

function patchApp(source) {
    const changes = [
        ["import './workspace.css';", "import './workspace.css';\nimport './components/notifications/notifications.css';\nimport { useNotificationFeed } from './components/notifications/useNotificationFeed';"],
        ["const CoursesDesk = lazy(", "const NotificationCentre = lazy(() => import('./components/notifications/NotificationCentre'));\nconst CoursesDesk = lazy("],
        ["        finance: 'M3 5h18v15H3z M3 8h18 M15 12h6 M15 16h3'", "        notifications: 'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9 M10 21h4',\n        finance: 'M3 5h18v15H3z M3 8h18 M15 12h6 M15 16h3'"],
        ["    const orgId = workspace?.organization._id;", "    const orgId = workspace?.organization._id;\n    const notificationFeed = useNotificationFeed({\n        orgId, role, userId: user?._id, enabled: Boolean(workspace && !busy)\n    });"],
        ["        ['overview', 'Overview'],", "        ['overview', 'Overview'],\n        ['notifications', 'Notifications'],"],
        ["        if (next === 'overview') return;", "        if (next === 'overview' || next === 'notifications') return;"],
        ["                            <span>{t}</span>\n                        </button>)}", "                            <span>{t}</span>\n                            {k === 'notifications' && notificationFeed.data?.unreadCount > 0 && (\n                                <span className=\"ts-notification-badge\" aria-label={notificationFeed.data.unreadCount + ' unread notifications'}>\n                                    {notificationFeed.data.unreadCount}\n                                </span>\n                            )}\n                        </button>)}"],
        ["                            {screen === 'overview' && <LearningOverview", "                            {screen === 'notifications' && <NotificationCentre\n                                key={`${user._id}:${orgId}:${role}`}\n                                orgId={orgId}\n                                role={role}\n                                feed={notificationFeed}\n                                busy={busy}\n                                tryStartDesk={tryStartDesk}\n                                finishDesk={finishDesk}\n                            />}\n                            {screen === 'overview' && <LearningOverview"]
    ];
    for (const [index, values] of changes.entries()) {
        source = replaceOnce(source, ...values, 'App.jsx change ' + (index + 1));
    }
    return source;
}

function patchRoutes(source) {
    return replaceOnce(source, 'module.exports = router;',
        '// Session 172: authenticate and resolve tenant before entering child routes.\n' +
        'router.use("/:organizationId/notifications", authenticateUser, requireTenant,\n' +
        '    require("./notificationRoutes"));\n\nmodule.exports = router;', 'organizationRoutes.js export');
}

function patchServer(source) {
    return replaceOnce(source, 'await Payment.init();',
        'await Payment.init();\n' +
        '        // Session 172: indexes must exist before notification requests.\n' +
        '        await require("./models/Notification").init();\n' +
        '        await require("./models/NotificationPreference").init();\n' +
        '        await require("./models/Announcement").init();', 'server.js payment initialization');
}

function main() {
    const option = process.argv[2];
    if (!['--check', '--apply'].includes(option)) throw new Error('Use --check or --apply.');
    const root = path.resolve(__dirname, '..');
    const targets = [
        ['client/src/App.jsx', patchApp],
        ['server/routes/organizationRoutes.js', patchRoutes],
        ['server/server.js', patchServer]
    ];
    for (const name of [
        'server/models/Notification.js', 'server/models/Announcement.js',
        'server/models/NotificationPreference.js', 'server/services/notificationFeed.js',
        'server/validators/notificationValidator.js', 'server/controllers/notificationController.js',
        'server/routes/notificationRoutes.js',
        'client/src/components/notifications/NotificationCentre.jsx',
        'client/src/components/notifications/useNotificationFeed.js',
        'client/src/components/notifications/notifications.css'
    ]) {
        if (!fs.existsSync(path.join(root, name))) throw new Error('Missing update file: ' + name);
    }
    const changes = targets.map(([name, patch]) => {
        const fullPath = path.join(root, name);
        const original = fs.readFileSync(fullPath, 'utf8');
        const normalized = original.replace(/\r\n/g, '\n');
        const updated = patch(normalized);
        return { name, fullPath, original, updated: original.includes('\r\n')
            ? updated.replace(/\n/g, '\r\n') : updated };
    });
    for (const change of changes) {
        console.log('PASS anchors: ' + change.name);
    }
    if (option === '--check') {
        console.log('Dry run passed; no existing files modified.');
        return;
    }
    const pending = changes.filter(change => change.original !== change.updated);
    if (!pending.length) {
        console.log('Session 172 integration already applied.');
        return;
    }
    const backup = fs.mkdtempSync(path.join(root, '.session172-backup-'));
    for (const change of pending) {
        const target = path.join(backup, change.name);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, change.original, { flag: 'wx' });
    }
    try {
        for (const change of pending) fs.writeFileSync(change.fullPath, change.updated);
    } catch (error) {
        for (const change of pending) fs.writeFileSync(change.fullPath, change.original);
        throw error;
    }
    console.log('Session 172 integration applied. Previous files backed up at ' + backup);
    console.log('Restart backend and run tests. No other existing source files changed.');
}

if (require.main === module) {
    try { main(); } catch (error) {
        console.error(error.message);
        process.exitCode = 1;
    }
}
module.exports = { patchApp, patchRoutes, patchServer, replaceOnce };
