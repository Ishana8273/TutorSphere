const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../client/src');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const app = read('App.jsx');
const css = read('workspace.css');
const toast = read('components/ui/Toast.jsx');
let passed = 0;

function test(name, check) {
    check();
    passed++;
    console.log('PASS', name);
}

test('Skip link points to focusable workspace content', () => {
    assert.match(app, /href="#workspace-main"/);
    assert.match(app, /id="workspace-main" tabIndex=\{-1\}/);
    assert.match(css, /\.ts-workspace-skip:focus\s*\{/);
});

test('Mobile toggle controls the complete collapsible region', () => {
    assert.match(app, /aria-controls="workspace-controls"/);
    const start = app.indexOf('id="workspace-controls"');
    const end = app.indexOf('</aside>', start);
    assert.ok(start >= 0 && end > start);
    const region = app.slice(start, end);
    for (const text of ['Learning workspace', 'My role', 'Workspace navigation', 'My profile', 'My workspaces & invitations']) {
        assert.ok(region.includes(text), text);
    }
    assert.match(css, /\.shell \.side:not\(\.mobile-open\) \.workspace-controls\s*\{\s*display: none/);
});

test('Escape closes navigation and restores toggle focus', () => {
    assert.match(app, /event\.key === 'Escape'[\s\S]{0,120}closeMenu\(\)/);
    assert.match(app, /function closeMenu\(\)\s*\{\s*setMenuOpen\(false\);\s*menuButtonRef\.current\?\.focus\(\)/);
});

test('Route changes focus the screen heading', () => {
    assert.match(app, /previous !== location[\s\S]{0,80}screenHeadingRef\.current\?\.focus\(\)/);
    assert.match(app, /<h1 ref=\{screenHeadingRef\} tabIndex=\{-1\}>/);
});

test('Workspace clearing closes menu and clears request scope', () => {
    assert.match(app, /function clearWorkspace\(\)\s*\{\s*setMenuOpen\(false\);\s*invalidateWorkspaceReads\(\);\s*toast\.clear\(\)/);
});

test('A workspace without an allowed role fails closed', () => {
    assert.match(app, /const selectedRole = preferredRole \|\| permitted\[0\];\s*if \(!selectedRole\)\s*\{\s*throw new Error/);
    assert.ok(app.indexOf('No authorized workspace role is available.') < app.indexOf('setWorkspace(w);'));
});

test('Page recovery calls read navigation, never a write handler', () => {
    assert.match(app, /error && !busy && workspace && !data && \([\s\S]{0,500}navigate\(screen\);[\s\S]{0,100}Retry loading this page/);
});

test('Parent links are cleared before each fresh check', () => {
    assert.match(app, /async function loadParentChildren\([\s\S]{0,220}setChildren\(\[\]\);\s*setChild\(''\);\s*clearAcademic\(\);\s*const result = await workspaceRead\(organizationId, '\/my-children'\)/);
    assert.ok(app.includes('Connections could not be confirmed. Refresh linked children to check again.'));
});

test('Error notifications do not disappear on a timer', () => {
    assert.match(toast, /if \(paused \|\| item\.type === 'error'\) return;/);
    assert.match(toast, /aria-label="Dismiss notification"/);
    assert.match(toast, /role=\{item\.type === 'error' \? 'alert' : 'status'\}/);
});

test('Narrow screens and keyboard focus have explicit styles', () => {
    assert.match(css, /:focus-visible\s*\{\s*outline: 3px solid/);
    assert.match(css, /\.shell \.mobile-menu-toggle\s*\{\s*min-height: 44px/);
    assert.match(css, /@media \(max-width: 380px\)/);
});

console.log(`${passed} UI audit source checks passed.`);
