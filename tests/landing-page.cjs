const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const landing = fs.readFileSync(path.join(root, 'client/src/components/landing/LinenLanding.jsx'), 'utf8');
const app = fs.readFileSync(path.join(root, 'client/src/App.jsx'), 'utf8');
const assets = path.join(root, 'client/public/landing-pages');
const scene = fs.readFileSync(path.join(assets, 'inner-green-3d.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'client/src/components/landing/linenLanding.css'), 'utf8');
let passed = 0;
function test(name, callback) {
    callback();
    passed += 1;
    console.log('PASS', name);
}

// Execute the actual message receiver in isolation, without React or a browser.
const receiverBody = landing.split('    receiveScene = event => {\n')[1].split('\n    };\n')[0];
function harness(busy = false) {
    const frameWindow = {};
    const actions = [];
    const context = {
        frame: { contentWindow: frameWindow },
        props: {
            busy,
            onSignIn: () => actions.push('login'),
            onJoin: role => actions.push(role)
        },
        setState: state => actions.push(state.ready ? 'ready' : 'state'),
        failScene: () => actions.push('failed')
    };
    const globals = {
        window: { clearTimeout() {} },
        document: { getElementById: id => ({ scrollIntoView: () => actions.push(id) }) }
    };
    const receiver = vm.runInNewContext(`(function (event) {${receiverBody}\n})`, globals).bind(context);
    const send = (action, source = frameWindow, origin = 'null', marker = 'tutorsphere-grove-v1') => {
        receiver({ source, origin, data: { source: marker, action } });
    };
    return { actions, send, context, receiver };
}

test('Role-specific signup options exist in the existing App', () => {
    for (const role of ['student', 'tutor', 'parent', 'institute']) {
        assert.ok(landing.includes(`key: '${role}'`));
        assert.match(app, new RegExp(`\\n    ${role}: \\{`));
    }
    assert.ok(app.includes('setKind(selectedKind);'));
    assert.ok(app.includes("go('signup');"));
    assert.ok(app.includes("go('login');"));
    assert.ok(app.includes('Object.hasOwn(signupDesigns, selectedKind)'));
});
test('Public page keeps the session-restoration guard', () => {
    assert.ok(app.includes("if (!user && view === 'landing')"));
    assert.ok(app.includes('busy={busy}'));
    assert.ok(landing.includes('Restoring session…'));
    assert.ok(landing.includes('disabled={busy}'));
});
test('Heavy scene remains optional and scripts-only sandboxed', () => {
    assert.match(landing, /scene: false/);
    assert.ok(landing.includes('{scene && <section'));
    assert.ok(landing.includes('sandbox="allow-scripts"'));
    assert.ok(!landing.includes('allow-same-origin'));
});
test('Local assets exist; no added font file', () => {
    for (const name of ['grove.webp', 'student.webp', 'tutor.webp', 'inner-green-assets/three.min.js']) {
        assert.ok(fs.statSync(path.join(assets, name)).size > 0);
    }
    assert.ok(!scene.includes('lexend-latin.woff2'));
    assert.ok(scene.includes('new THREE.WebGLRenderer'));
});
test('Reduced motion avoids loading the original scene', () => {
    assert.ok(landing.includes('if (this.state.reduced) return;'));
    assert.ok(landing.includes('scene: reduced ? false : previous.scene'));
    assert.ok(css.includes('@media (prefers-reduced-motion: reduce)'));
});
test('Valid iframe actions navigate using fixed application callbacks', () => {
    const h = harness();
    for (const action of ['student', 'tutor', 'login', 'home', 'roles']) h.send(action);
    assert.deepEqual(h.actions, ['student', 'tutor', 'login', 'linen-home', 'linen-roles']);
});
test('Wrong window, wrong origin and wrong marker are ignored', () => {
    const h = harness();
    h.send('login', {});
    h.send('login', h.context.frame.contentWindow, 'https://example.invalid');
    h.send('login', h.context.frame.contentWindow, 'null', 'wrong');
    assert.deepEqual(h.actions, []);
});
test('Unrecognized actions and malformed data cannot navigate', () => {
    const h = harness();
    h.send('https://example.invalid');
    h.send('delete');
    h.receiver({ source: h.context.frame.contentWindow, origin: 'null', data: null });
    assert.deepEqual(h.actions, []);
});
test('Busy authentication rejects scene signup and login actions', () => {
    const h = harness(true);
    for (const action of ['student', 'tutor', 'login']) h.send(action);
    assert.deepEqual(h.actions, []);
});
test('Ready and failure events take their defined paths', () => {
    const h = harness();
    h.send('ready');
    h.send('failed');
    assert.deepEqual(h.actions, ['ready', 'failed']);
});
test('Unmounted frame messages are ignored', () => {
    const h = harness();
    h.context.frame = null;
    h.send('login');
    assert.deepEqual(h.actions, []);
});
test('Unconnected public tutor search and booking are not advertised as working', () => {
    assert.ok(landing.includes('Public tutor discovery and demo-class booking are not connected'));
    assert.ok(!landing.includes('href="/tutors"'));
    assert.ok(!landing.includes('fetch('));
});
console.log(`${passed} landing-page checks passed.`);
