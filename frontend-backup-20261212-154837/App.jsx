import { useEffect, useRef, useState } from 'react';
import { login, logout, restoreSession, listOrganizations, getOrganization,
    workspaceRead, registerAccount, listInvitations, acceptWorkspaceInvite, createWorkspace } from './api';

const roles = { admin: 'Administrator', tutor: 'Tutor', student: 'Student', parent: 'Parent / guardian' };
const roleList = m => Object.keys(roles).filter(r => m.roles.includes(r));
const name = u => `${u.firstName} ${u.lastName}`;
const date = value => new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(value));
const money = value => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(value / 100);
const id = encodeURIComponent;
function Brand() { return <div className="brand"><svg viewBox="0 0 36 36" aria-hidden="true"><path d="M5 8Q12 3 18 10Q24 3 31 8V29Q24 24 18 30Q12 24 5 29Z M18 10V30"/><circle cx="18" cy="5" r="2.4"/></svg>Tutor<span>Sphere</span></div>; }
function Metric({ label, value }) { return <article className="card metric"><small>{label}</small><strong>{value}</strong></article>; }
function Empty({ children }) { return <p className="empty">{children}</p>; }
function Pager({ data, load, busy }) { return <div className="pager"><button disabled={busy || data.page <= 1} onClick={() => load(data.page - 1)}>Previous</button><small>Page {data.page}</small><button disabled={busy || !data.hasMore} onClick={() => load(data.page + 1)}>Next</button></div>; }

function Marks({ report }) {
    const { summary: s, examination: e } = report;
    return <section className="stack"><article className="hero"><small>PUBLISHED RESULT</small><h2>{e.title}</h2><div className="score">{s.marksObtained} <span>/ {s.totalMaxMarks}</span></div><p>{s.percentage.toFixed(2)}% · {s.attended} attended · {s.absent} absent</p></article>
        <div className="card"><h2>Subject-wise marks</h2>{e.papers.map(p => <div className="subject" key={p._id}><div className="row"><strong>{p.subject}</strong><strong>{p.status === 'absent' ? `Absent · max ${p.maxMarks}` : `${p.marks} / ${p.maxMarks}`}</strong></div>{p.status === 'absent' ? <small>Not attempted — discuss next steps with your tutor.</small> : <progress max={p.maxMarks} value={p.marks} aria-label={`${p.subject} marks`}/>}</div>)}<small>Absent papers count in the total maximum; no rank or pass/fail is inferred.</small></div></section>;
}
function Finance({ report, role, load, busy }) {
    const s = report.summary;
    return <section className="stack"><small>Recorded fees · as of {report.asOfDate} IST</small><div className="metrics"><Metric label="Net payable" value={money(s.payableAmountPaise)}/><Metric label="Paid" value={money(s.amountPaidPaise)}/><Metric label="Outstanding" value={money(s.balancePaise)}/><Metric label="Gross invoiced" value={money(s.totalAmountPaise)}/><Metric label="Discounts" value={money(s.discountAmountPaise)}/><Metric label="Overdue" value={money(s.overdueAmountPaise)}/></div><article className="card"><h2>Payment progress</h2><progress max={s.payableAmountPaise || 1} value={s.amountPaidPaise} aria-label="Payment completion"/><p>{s.invoiceCount} invoices · {s.paidInvoiceCount} paid · {s.partiallyPaidInvoiceCount} partial · {s.unpaidInvoiceCount} unpaid</p><small>Next outstanding due: {s.nextOutstandingDueDate || 'None'}</small></article>{role === 'admin' && <article className="card"><h2>Payment methods</h2>{report.paymentMethods.map(m => <div className="row item" key={m.
}
export default function App() {
    const [user, setUser] = useState(null), [view, setView] = useState('landing');
    const [busy, setBusy] = useState(true), [error, setError] = useState(''), [notice, setNotice] = useState('');
    const [orgs, setOrgs] = useState([]), [invites, setInvites] = useState([]), [workspace, setWorkspace] = useState(null);
    const [role, setRole] = useState(''), [screen, setScreen] = useState('overview'), [data, setData] = useState(null);
    const [children, setChildren] = useState([]), [child, setChild] = useState(''), [result, setResult] = useState(null);
    const [kind, setKind] = useState('student');
    const lock = useRef(true);
    function clearAcademic() { setData(null); setResult(null); }
    function clearWorkspace() { setWorkspace(null); setRole(''); setScreen('overview'); setChildren([]); setChild(''); clearAcademic(); }
    function reset() { setUser(null); setOrgs([]); setInvites([]); clearWorkspace(); setView('login'); }
    async function reloadAccount() { setOrgs(await listOrganizations()); setInvites(await listInvitations()); }
    useEffect(() => {
        let cancelled = false;
        (async () => { try { const u = await restoreSession(); if (cancelled || !u) return;
            const o = await listOrganizations(), i = await listInvitations();
            if (!cancelled) { setUser(u); setOrgs(o); setInvites(i); }
        } catch (e) { if (!cancelled) setError(e.message); }
        finally { if (!cancelled) { lock.current = false; setBusy(false); } } })();
        return () => { cancelled = true; };
    }, []);
    async function run(fn, authenticated = !!user) {
        if (lock.current) return;
        lock.current = true; setBusy(true); setError(''); setNotice('');
        try { await fn(); } catch (e) { if (authenticated && e.status === 401) reset(); setError(e.message); }
        finally { lock.current = false; setBusy(false); }
    }
    function go(v) { setView(v); setError(''); setNotice(''); }
    function submitAuth(e) {
        e.preventDefault(); const form = e.currentTarget, f = new FormData(form), password = f.get('password'); form.elements.password.value = ''; if (form.elements.confirm) form.elements.confirm.value = '';
        run(async () => {
            if (view === 'signup') {
                if (password !== f.get('confirm')) throw new Error('Passwords do not match.');
                if (new TextEncoder().encode(password).length > 72) throw new Error('Password must be at most 72 UTF-8 bytes.');
                const selectedRoles = kind === 'institute' ? ['tutor'] : [kind];
                if (kind === 'tutor' && f.get('guardian')) selectedRoles.push('parent');
                await registerAccount({ firstName: f.get('firstName'), lastName: f.get('lastName'), email: f.get('email'), password, roles: selectedRoles });
                setView('login'); setNotice('Account created. Sign in to continue onboarding.');
            } else { const u = await login(f.get('email'), password); setUser(u); clearWorkspace(); await reloadAccount(); }
        }, false);
    }
    function selectWorkspace(value) { run(async () => { clearWorkspace(); if (!value) return; const w = await getOrganization(value); setWorkspace(w); setRole(roleList(w.membership)[0] || ''); }); }
    const orgId = workspace?.organization._id;
    const learner = role === 'student' || role === 'parent';
    const allowedFinance = learner || role === 'admin';
    function academicPath(which, target = child) { return role === 'parent' ? `/my-children/${id(target)}/${which}` : `/my-${which}`; }
    async function fetchScreen(next, page = 1, target = child) {
        clearAcademic(); setScreen(next);
        if (next === 'overview') return;
        if (next === 'courses') { const c = await workspaceRead(orgId, '/courses'); const b = role === 'admin' ? await workspaceRead(orgId, '/batches') : null; setData({ courses: c.courses, batches: b?.batches ?? [] }); return; }
        if (role === 'parent' && !target) return;
        if (next === 'examinations') setData(await workspaceRead(orgId, `${academicPath('examinations', target)}?page=${page}`));
        if (next === 'finances') { const p = role === 'admin' ? '/finance-analytics' : academicPath('finances', target); const r = await workspaceRead(orgId, `${p}?page=${page}`); setData(role === 'admin' ? r.analytics : r.dashboard); }
    }
    function navigate(next) { run(async () => { clearAcademic(); setScreen(next); if (role === 'parent') { setChildren([]); setChild(''); const c = await workspaceRead(orgId, '/my-children'); setChildren(c.children); if (next !== 'overview') return; } await fetchScreen(next); }); }
    function openResult(exam) { run(async () => { setResult(null); const r = await workspaceRead(orgId, `${academicPath('examinations')}/${id(exam._id)}/result`); setResult(r.report); }); }
    if (!user) return <main className="public"><header className="public-head"><Brand/><button className="outline" disabled={busy} onClick={() => go(view === 'landing' ? 'login' : 'landing')}>{view === 'landing' ? 'Sign in' : 'Home'}</button></header>
        {view === 'landing' ? <><section className="landing"><div className="stack"><small className="eyebrow">A SPACE FOR EVERY LEARNER</small><h1>Learning grows<br/> <em>together.</em></h1><p>Connect teachers, students and families. Make every lesson, assessment and moment of progress count.</p><button className="primary" disabled={busy} onClick={() => go('signup')}>Start your learning journey →</button>{busy && <small role="status">Restoring session…</small>}{error && <p role="alert" className="error">{error}</p>}</div><div className="orbit"><div className="orbit-core"><Brand/><small>Learn · Teach · Grow</small></div><div className="orbit-note n1">✦ Meaningful feedback</div><div className="orbit-note n2">◎ Learning milestones</div><div className="orbit-note n3">↗ Connected families</div></div></section><section className="public-features">{[['Students','Learn at your pace'],['Tutors','Teach with clarity'],['Parents','Support every step'],['Institutes','Build a learning community']].
    return <div className="shell"><aside className="side"><Brand/><label>Learning workspace<select value={orgId || ''} disabled={busy} onChange={e => selectWorkspace(e.target.value)}><option value="">Choose workspace</option>{orgs.map(o => <option key={o.organization._id} value={o.organization._id}>{o.organization.name}</option>)}</select></label>{workspace && <label>My role<select value={role} disabled={busy} onChange={e => { setRole(e.target.value); setScreen('overview'); setChildren([]); setChild(''); clearAcademic(); setError(''); }}>{roleList(workspace.membership).map(r => <option key={r} value={r}>{roles[r]}</option>)}</select></label>}<nav aria-label="Workspace navigation">{(workspace ? [['overview','Overview'],...(['admin','tutor'].includes(role) ? [['courses',role === 'admin' ? 'Courses & batches' : 'Course catalogue']] : []),...(learner ? [['examinations','Exams & results']] : []),...(allowedFinance ? [['finances','Fees overview']] : [])] : []).map(([k,t]) => <button key={k} 
    {!workspace ? <section className="stack"><article className="hero"><small>WELCOME TO TUTORSPHERE</small><h2>Hello, {user.firstName}.</h2><p>Choose your learning workspace or accept an invitation from your centre.</p></article><article className="card"><h2>Invitations</h2>{!invites.length && <Empty>No pending invitations. Ask your learning centre to invite your registered email.</Empty>}{invites.map(i => <div className="row item" key={i._id}><div><strong>{i.organizationId.name}</strong><small>{roles[i.role]} · expires {date(i.expiresAt)}</small></div><button className="primary" disabled={busy} onClick={() => run(async () => { await acceptWorkspaceInvite(i._id); setNotice('Invitation accepted. Choose your workspace.'); setInvites(old => old.filter(x => x._id !== i._id)); await reloadAccount(); })}>Accept</button></div>)}</article>{user.roles.includes('tutor') && <form className="card form" onSubmit={e => { e.preventDefault(); const form = e.currentTarget, f = new FormData(form); run(
    {role === 'parent' && screen !== 'overview' && <label className="card">Linked child<select disabled={busy} value={child} onChange={e => { const c = e.target.value; run(async () => { setChild(c); await fetchScreen(screen, 1, c); }); }}><option value="">Select an authorized child</option>{children.map(c => <option key={c.studentMembershipId} value={c.studentMembershipId}>{name(c)}</option>)}</select>{!children.length && <small>No active links. Ask your centre to verify and link your child.</small>}</label>}
    {screen === 'courses' && data && <><div className="metrics"><Metric label="Active courses" value={data.courses.length}/>{role === 'admin' && <Metric label="Active batches" value={data.batches.length}/>}</div><article className="card"><h2>Course catalogue</h2>{!data.courses.length && <Empty>No active courses.</Empty>}{data.courses.map(c => <div className="item" key={c._id}><strong>{c.name}</strong><small>{c.code} · {c.description || 'No description'}</small></div>)}</article>{role === 'admin' && <article className="card"><h2>Batch catalogue</h2>{!data.batches.length && <Empty>No active batches.</Empty>}{data.batches.map(b => <div className="item" key={b._id}><strong>{b.name}</strong><small>{b.code} · capacity {b.capacity}</small></div>)}</article>}</>}
    {screen === 'examinations' && data && <div className="exam-grid"><article className="card"><h2>Examination history</h2>{!data.examinations.length && <Empty>No visible examinations on this page.</Empty>}{data.examinations.map(e => <div className="item" key={e._id}><div className="row"><div><strong>{e.title}</strong><small>{e.status === 'results_published' ? 'Results published' : 'Scheduled'}</small></div>{e.status === 'results_published' && <button className="primary" disabled={busy} onClick={() => openResult(e)}>View marks</button>}</div>{e.papers.map(p => <small key={p._id}>{p.subject} · {date(p.startAt)} · max {p.maxMarks}</small>)}</div>)}<Pager data={data} busy={busy} load={p => run(() => fetchScreen(screen,p))}/></article>{result ? <Marks report={result}/> : <article className="card"><h2>Learning progress</h2><p>Select a published examination to see your subject-wise marks and next steps.</p></article>}</div>}
    {screen === 'finances' && data && <Finance report={data} role={role} busy={busy} load={p => run(() => fetchScreen(screen,p))}/>}</section>}
    </main></div>;
}
