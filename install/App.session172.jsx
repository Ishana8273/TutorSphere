import { Component, lazy, Suspense, useEffect, useRef, useState } from 'react';
import './workspace.css';
import './components/notifications/notifications.css';
import { useNotificationFeed } from './components/notifications/useNotificationFeed';
import LinenLanding from './components/landing/LinenLanding';
import ToastProvider from './components/ui/Toast';
import { useToast } from './components/ui/toastContext';
import { TableSkeleton } from './components/ui/Skeleton';
import SearchableSelect from './components/ui/SearchableSelect';
import {
    login,
    logout,
    restoreSession,
    listOrganizations,
    getOrganization,
    workspaceRead,
    workspaceWrite,
    registerAccount,
    listInvitations,
    acceptWorkspaceInvite,
    createWorkspace,
    verifyAccount,
    resendAccountVerification,
    requestPasswordReset,
    resetAccountPassword,
    getMyProfile,
    saveMyRoleProfile,
    addMyAccountRole,
    clearClientSession,
    invalidateWorkspaceReads
} from './api';
import { DeskActivity } from './DeskActivity';
import ProfileDesk from './ProfileDesk';
import { AccountOnboarding, WorkspaceOnboarding } from './OnboardingDesk';
import InstituteProfileDesk from './InstituteProfileDesk';
import { SignupDetails, InstituteCreationDetails } from './RegistrationDetails';
// Public pages and account selection no longer eagerly load academic desks.
const NotificationCentre = lazy(() => import('./components/notifications/NotificationCentre'));
const CoursesDesk = lazy(() => import('./AcademicWorkspace').then(module => ({ default: module.CoursesDesk })));
const PeopleDesk = lazy(() => import('./AcademicWorkspace').then(module => ({ default: module.PeopleDesk })));
const GuardianDesk = lazy(() => import('./AcademicWorkspace').then(module => ({ default: module.GuardianDesk })));
const TeachingDesk = lazy(() => import('./AcademicWorkspace').then(module => ({ default: module.TeachingDesk })));
const LearnerDesk = lazy(() => import('./AcademicWorkspace').then(module => ({ default: module.LearnerDesk })));
const LearnerInvoices = lazy(() => import('./AcademicWorkspace').then(module => ({ default: module.LearnerInvoices })));
const LearningOverview = lazy(() => import('./AcademicWorkspace').then(module => ({ default: module.LearningOverview })));

class AcademicModuleBoundary extends Component {
    state = { failed: false };

    static getDerivedStateFromError() {
        return { failed: true };
    }

    render() {
        if (this.state.failed) {
            return (
                <article className="card" role="alert">
                    <h2>Unable to open academic workspace</h2>
                    <p>Reload the application to try again. Unsaved changes may be lost.</p>
                    <button type="button" onClick={() => window.location.reload()}>
                        Reload application
                    </button>
                </article>
            );
        }
        return this.props.children;
    }
}

const roles = {
    admin: 'Administrator',
    tutor: 'Tutor',
    student: 'Student',
    parent: 'Parent / guardian'
};
const roleList = m => Object.keys(roles).filter(r => m.roles.includes(r));
const name = u => `${u.firstName} ${u.lastName}`;
const date = value => new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kolkata'
}).format(new Date(value));
const money = value => new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR'
}).format(value / 100);
const id = encodeURIComponent;

const signupDesigns = {
    student: {
        label: 'Student',
        icon: 'courses',
        heading: 'Begin your learning journey.',
        emphasis: 'Learn with confidence.',
        description: 'Build knowledge, explore your strengths and grow with feedback from your tutors.',
        action: 'Create student account',
        steps: ['Create your learner account', 'Accept a tutor or learning centre invitation', 'Explore classes and academic progress']
    },
    parent: {
        label: 'Parent / guardian',
        icon: 'people',
        heading: 'Support every step.',
        emphasis: 'Grow together.',
        description: 'Stay connected to your child’s learning through attendance, assessments and tutor feedback.',
        action: 'Create guardian account',
        steps: ['Create your guardian account', 'Join the learning centre', 'Request a guardian connection for independent review']
    },
    tutor: {
        label: 'Tutor',
        icon: 'assignments',
        heading: 'Inspire curious minds.',
        emphasis: 'Teach with purpose.',
        description: 'Organize your classes and help every learner make meaningful progress.',
        action: 'Create tutor account',
        steps: ['Create your teaching account', 'Join an institute or create a solo workspace', 'Organize teaching and assessments']
    },
    institute: {
        label: 'Institute owner',
        icon: 'overview',
        heading: 'Build a learning community.',
        emphasis: 'Bring people together.',
        description: 'Connect your educators, students and families in one organized academic workspace.',
        action: 'Create institute owner account',
        steps: ['Create your tutor account', 'Establish an institute workspace after sign-in', 'Set up courses, batches and invitations']
    }
};

// Read only the namespaced optional fields for the selected form.
function optionalDetails(form, prefix) {
    const start = `${prefix}.`;
    return Object.fromEntries(
        Array.from(form.entries())
            .filter(([key, value]) => (
                key.startsWith(start) &&
                typeof value === 'string' &&
                value.trim() !== ''
            ))
            .map(([key, value]) => [key.slice(start.length), value.trim()])
    );
}

function PasswordField({ name, label, autoComplete, minLength = 1, busy }) {
    const [visible, setVisible] = useState(false);
    const fieldId = `auth-${name}`;

    return (
        <div className="password-field">
            <label htmlFor={fieldId}>{label}</label>
            <div className="password-control">
                <input
                    id={fieldId}
                    name={name}
                    type={visible ? 'text' : 'password'}
                    autoComplete={autoComplete}
                    minLength={minLength}
                    required
                    disabled={busy}
                    spellCheck={false}
                    autoCapitalize="none"
                />
                <button
                    type="button"
                    className="password-toggle"
                    aria-label={`${visible ? 'Hide' : 'Show'} ${label.toLowerCase()}`}
                    aria-controls={fieldId}
                    disabled={busy}
                    onClick={() => setVisible(previous => !previous)}
                >
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
                        <circle cx="12" cy="12" r="3" />
                        {visible && <path d="M3 3l18 18" />}
                    </svg>
                    {visible ? 'Hide' : 'Show'}
                </button>
            </div>
        </div>
    );
}

function Brand() {
    return <div className="brand"><svg viewBox="0 0 36 36" aria-hidden="true">
            <path d="M5 8Q12 3 18 10Q24 3 31 8V29Q24 24 18 30Q12 24 5 29Z M18 10V30" />
            <circle
                cx="18"
                cy="5"
                r="2.4"
            />
        </svg>Tutor<span>Sphere</span></div>;
}

function NavIcon({
    screen
}) {
    const paths = {
        overview: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
        courses: 'M4 4h6c2 0 2 2 2 2s0-2 2-2h6v15h-6c-2 0-2 2-2 2s0-2-2-2H4z M12 6v15',
        people: 'M16 21v-2c0-3-2-4-5-4H8c-3 0-5 1-5 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M17 3a4 4 0 0 1 0 8 M18 15c2 0 3 2 3 4v2',
        attendance: 'M4 6h16v15H4z M8 3v6 M16 3v6 M4 10h16 M8 16l2 2 5-5',
        assignments: 'M6 3h12v18H6z M9 8h6 M9 12h6 M9 16h4',
        exams: 'M12 3a6 6 0 1 0 0 12 6 6 0 0 0 0-12 M9 14l-2 7 5-3 5 3-2-7 M9 9l2 2 4-4',
        progress: 'M4 20V4 M4 20h17 M8 16l4-5 3 2 5-7',
        notifications: 'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9 M10 21h4',
        finance: 'M3 5h18v15H3z M3 8h18 M15 12h6 M15 16h3'
    };
    const key = screen.startsWith('attendance')
        ? 'attendance'
        : screen.startsWith('assignments')
            ? 'assignments'
            : screen.startsWith('exam') ? 'exams' : screen === 'guardian-requests' ? 'people' : screen === 'academic-progress' ? 'progress' : screen.includes('fee') || screen === 'finances' ? 'finance' : screen;
    return <svg
        className="nav-icon"
        viewBox="0 0 24 24"
        aria-hidden="true"
    >
        <path d={paths[key] || paths.overview} />
    </svg>;
}

function Metric({
    label,
    value
}) {
    return <article className="card metric">
        <small>{label}</small>
        <strong>{value}</strong>
    </article>;
}

function Empty({
    children
}) {
    return <p className="empty">{children}</p>;
}

function Pager({
    data,
    load,
    busy
}) {
    return <div className="pager">
        <button disabled={busy || data.page <= 1} onClick={() => load(data.page - 1)}>Previous</button>
        <small>Page {data.page}</small>
        <button disabled={busy || !data.hasMore} onClick={() => load(data.page + 1)}>Next</button>
    </div>;
}

function Marks({
    report
}) {
    const {
        summary: s,
        examination: e
    } = report;
    return <section className="stack">
        <article className="hero">
            <small>PUBLISHED RESULT</small>
            <h2>{e.title}</h2>
            <div className="score">{s.marksObtained} <span>/ {s.totalMaxMarks}</span></div>
            <p>{s.percentage.toFixed(2)}% · {s.attended} attended · {s.absent} absent</p>
        </article>
        <div className="card">
            <h2>Subject-wise marks</h2>
            {e.papers.map(p => <div className="subject" key={p._id}>
                <div className="row">
                    <strong>{p.subject}</strong>
                    <strong>
                        {p.status === 'absent' ? `Absent · max ${p.maxMarks}` : `${p.marks} / ${p.maxMarks}`}
                    </strong>
                </div>
                {p.status === 'absent' ? <small>Not attempted — discuss next steps with your tutor.</small> : <progress
                    max={p.maxMarks}
                    value={p.marks}
                    aria-label={`${p.subject} marks`}
                />}
            </div>)}
            <small>Absent papers count in the total maximum; no rank or pass/fail is inferred.</small>
        </div>
    </section>;
}

function Finance({
    report,
    role,
    load,
    busy
}) {
    const s = report.summary;
    return <section className="stack">
        <small>Recorded fees · as of {report.asOfDate} IST</small>
        <div className="metrics">
            <Metric label="Net payable" value={money(s.payableAmountPaise)} />
            <Metric label="Paid" value={money(s.amountPaidPaise)} />
            <Metric label="Outstanding" value={money(s.balancePaise)} />
            <Metric label="Gross invoiced" value={money(s.totalAmountPaise)} />
            <Metric label="Discounts" value={money(s.discountAmountPaise)} />
            <Metric label="Overdue" value={money(s.overdueAmountPaise)} />
        </div>
        <article className="card">
            <h2>Payment progress</h2>
            <progress
                max={s.payableAmountPaise || 1}
                value={s.amountPaidPaise}
                aria-label="Payment completion"
            />
            <p>{s.invoiceCount} invoices · {s.paidInvoiceCount} paid · {s.partiallyPaidInvoiceCount} partial · {s.unpaidInvoiceCount} unpaid</p>
            <small>Next outstanding due: {s.nextOutstandingDueDate || 'None'}</small>
        </article>
        {role === 'admin' && <article className="card">
            <h2>Payment methods</h2>
            {report.paymentMethods.map(m => <div className="row item" key={m.method}>
                <strong>{m.method.replaceAll('_', ' ')} ({m.paymentCount})</strong>
                <strong>
                    {money(m.amountPaise)}
                </strong>
            </div>)}
        </article>}
        <article className="card">
            <h2>
                {role === 'admin' ? 'Batch breakdown' : 'Invoices'}
            </h2>
            {(role === 'admin' ? report.batches : report.invoices).map(r => <div className="row item" key={role === 'admin' ? r.batchId : r.invoiceId}>
                <div>
                    <strong>
                        {role === 'admin' ? r.batchName : r.feeName}
                    </strong>
                    <small>
                        {role === 'admin' ? r.batchCode : r.billingPeriod || 'One-time fee'}
                    </small>
                </div>
                <strong>
                    {money(role === 'admin' ? r.summary.balancePaise : r.balancePaise)}
                </strong>
            </div>)}
            <Pager
                data={report}
                load={load}
                busy={busy}
            />
        </article>
    </section>;
}

function WorkspaceApp() {
    const toast = useToast();
    const [user, setUser] = useState(null),
        [view, setView] = useState('landing');
    const [appBusy, setBusy] = useState(true),
        [error, setError] = useState(''),
        [notice, setNotice] = useState('');
    const [orgs, setOrgs] = useState([]),
        [invites, setInvites] = useState([]),
        [workspace, setWorkspace] = useState(null);
    const [role, setRole] = useState(''),
        [screen, setScreen] = useState('overview'),
        [data, setData] = useState(null);
    const [children, setChildren] = useState([]),
        [child, setChild] = useState(''),
        [result, setResult] = useState(null);
    const [kind, setKind] = useState('student');
    const [workspaceType, setWorkspaceType] = useState('solo');
    const [verificationEmail, setVerificationEmail] = useState('');
    const [recoveryEmail, setRecoveryEmail] = useState('');
    const [profile, setProfile] = useState(null);
    const [profileRevision, setProfileRevision] = useState(0);
    const lock = useRef(true);
    const deskLock = useRef(false);
    const [deskBusy, setDeskBusy] = useState(false);
    const [menuOpen, setMenuOpen] = useState(false);
    const menuButtonRef = useRef(null);
    const screenHeadingRef = useRef(null);
    const previousLocation = useRef('');
    const location = user
        ? `workspace:${workspace?.organization._id || ''}:${role}:${screen}`
        : `public:${view}`;

    useEffect(() => {
        const previous = previousLocation.current;
        previousLocation.current = location;
        if (previous && previous !== location) {
            screenHeadingRef.current?.focus();
        }
    }, [location]);

    function closeMenu() {
        setMenuOpen(false);
        menuButtonRef.current?.focus();
    }
    const busy = appBusy || deskBusy;

    // App owns the shared lock. Desks can only acquire or release it.
    function tryStartDesk() {
        if (lock.current || deskLock.current) {
            return false;
        }

        deskLock.current = true;
        setDeskBusy(true);
        return true;
    }

    function finishDesk() {
        deskLock.current = false;
        setDeskBusy(false);
    }
    function clearAcademic() {
        setData(null);
        setResult(null);
    }
    function clearWorkspace() {
        setMenuOpen(false);
        invalidateWorkspaceReads();
        toast.clear();
        setProfile(null);
        setWorkspace(null);
        setRole('');
        setScreen('overview');
        setChildren([]);
        setChild('');
        clearAcademic();
    }
    function reset() {
        clearClientSession();
        setUser(null);
        setWorkspaceType('solo');
        setOrgs([]);
        setInvites([]);
        clearWorkspace();
        setView('login');
    }
    async function reloadAccount() {
        setOrgs(await listOrganizations());
        setInvites(await listInvitations());
    }
    useEffect(() => {
        let cancelled = false;
        (async () => {
            try {
                const u = await restoreSession();
                if (cancelled || !u) return;
                const o = await listOrganizations(),
                    i = await listInvitations();
                if (!cancelled) {
                    setUser(u);
                    setOrgs(o);
                    setInvites(i);
                }
            } catch (e) {
                if (!cancelled) setError(e.message);
            } finally {
                if (!cancelled) {
                    lock.current = false;
                    setBusy(false);
                }
            }
        })();
        return () => {
            cancelled = true;
        };
    }, []);
    async function run(fn, authenticated = !!user) {
        if (lock.current || deskLock.current) return;
        lock.current = true;
        setBusy(true);
        setError('');
        setNotice('');
        try {
            await fn();
        } catch (e) {
            if (authenticated && e.status === 401) {
                reset();
            } else if (authenticated) {
                toast.notify(e.message || 'Request failed.', 'error');
            }
            setError(e.message || 'Request failed.');
        } finally {
            lock.current = false;
            setBusy(false);
        }
    }
    function go(v) {
        setView(v);
        setError('');
        setNotice('');
    }
    function submitAuth(e) {
        e.preventDefault();
        const form = e.currentTarget,
            f = new FormData(form),
            password = f.get('password');
        if (form.elements.password) {
            form.elements.password.value = '';
        }
        if (form.elements.confirm) form.elements.confirm.value = '';
        run(async () => {
            if (view === 'forgot') {
                await requestPasswordReset({ email: f.get('email') });
                setRecoveryEmail(String(f.get('email')).trim());
                setView('reset');
                setNotice('If eligible, a reset code has been requested. Check your inbox and spam folder.');
            } else if (view === 'reset') {
                if (password !== f.get('confirm')) {
                    throw new Error('Passwords do not match.');
                }
                if (new TextEncoder().encode(password).length > 72) {
                    throw new Error('Password must be at most 72 UTF-8 bytes.');
                }
                await resetAccountPassword({
                    email: f.get('email'),
                    code: f.get('code'),
                    password
                });
                setRecoveryEmail('');
                setView('login');
                setNotice('Password reset successfully. Sign in with your new password.');
            } else if (view === 'signup') {
                if (password !== f.get('confirm')) throw new Error('Passwords do not match.');
                if (new TextEncoder().encode(password).length > 72) throw new Error('Password must be at most 72 UTF-8 bytes.');
                const selectedRoles = kind === 'institute' ? ['tutor'] : [kind];
                if (kind === 'tutor' && f.get('guardian')) selectedRoles.push('parent');
                const roleProfiles = Object.fromEntries(
                    selectedRoles.map(selectedRole => [
                        selectedRole,
                        optionalDetails(f, `profile.${selectedRole}`)
                    ])
                );
                const registered = await registerAccount({
                    firstName: f.get('firstName'),
                    lastName: f.get('lastName'),
                    email: f.get('email'),
                    password,
                    roles: selectedRoles,
                    roleProfiles
                });
                if (kind === 'institute') setWorkspaceType('institute');
                setVerificationEmail(String(f.get('email')).trim());
                setView('verify');
                setNotice(registered.verificationEmailSent
                    ? 'Account created. Check your email for the verification code.'
                    : 'Account created. Email delivery was not confirmed. Use Resend verification code.');
            } else if (view === 'verify') {
                await verifyAccount({
                    email: f.get('email'),
                    password,
                    code: f.get('code')
                });
                setView('login');
                setNotice('Email verified. You can now sign in.');
            } else if (view === 'resend') {
                await resendAccountVerification({
                    email: f.get('email'),
                    password
                });
                setVerificationEmail(String(f.get('email')).trim());
                setView('verify');
                setNotice('If eligible, a new code has been requested. Check your email.');
            } else {
                const u = await login(f.get('email'), password);
                setUser(u);
                clearWorkspace();
                await reloadAccount();
            }
        }, false);
    }
    function openProfile() {
        run(async () => {
            const result = await getMyProfile();
            clearWorkspace();
            setProfile(result.profile);
            setScreen('profile');
        });
    }
    function saveProfile(role, values) {
        run(async () => {
            const result = await saveMyRoleProfile(role, values);
            setProfile(result.profile);
            setProfileRevision(previous => previous + 1);
            toast.notify('Profile saved successfully.');
        });
    }
    function selectWorkspace(value, preferredRole) {
        run(async () => {
            clearWorkspace();
            if (!value) return;
            const w = await getOrganization(value);
            const permitted = roleList(w.membership);
            if (preferredRole && !permitted.includes(preferredRole)) {
                await reloadAccount();
                throw new Error('This workspace role is no longer available.');
            }
            const selectedRole = preferredRole || permitted[0];
            if (!selectedRole) {
                throw new Error('No authorized workspace role is available.');
            }
            setWorkspace(w);
            setRole(selectedRole);
            if (selectedRole === 'parent') {
                await loadParentChildren(value);
            }
        });
    }
    const orgId = workspace?.organization._id;
    const notificationFeed = useNotificationFeed({
        orgId, role, userId: user?._id, enabled: Boolean(workspace && !busy)
    });
    const awaitingScreenData = Boolean(
        appBusy && workspace && !data && (
            screen === 'examinations' ||
            screen === 'finances' ||
            screen === 'institute-profile' ||
            (screen === 'courses' && role === 'tutor')
        )
    );
    const learner = role === 'student' || role === 'parent';
    const allowedFinance = learner || role === 'admin';
    const canEditInstitute = role === 'admin' && workspace?.organization.type === 'institute';
    const canEditTeaching = role === 'admin' && workspace?.organization.type === 'solo';
    const canEditWorkspaceProfile = canEditInstitute || canEditTeaching;
    const workspaceProfilePath = canEditTeaching ? '/teaching-profile' : '/institute-profile';
    const workspaceProfileLabel = canEditTeaching ? 'Teaching profile' : 'Institute profile';
    const navigation = [
        ['overview', 'Overview'],
        ['notifications', 'Notifications'],
        ...(['admin', 'tutor'].includes(role)
            ? [
                ['courses', role === 'admin' ? 'Courses & batches' : 'My teaching batches'],
                ...(role === 'admin' ? [['people', 'People & connections']] : []),
                ['attendance-admin', 'Attendance'],
                ['assignments-admin', 'Assignments & feedback'],
                ['exams-admin', 'Examinations']
            ]
            : []),
        ...(learner
            ? [
                ...(role === 'student' ? [['assignments', 'My assignments']] : []),
                ['guardian-requests', 'Guardian connections'],
                ['attendance', 'Attendance'],
                ['academic-progress', 'Learning progress'],
                ['examinations', 'Exams & results']
            ]
            : []),
        ...(allowedFinance ? [['finances', 'Fees overview']] : []),
        ...(role === 'admin' ? [['fees-admin', 'Fee management']] : [])
    ];
    const expired = () => {
        reset();
        setError('Session expired. Please sign in again.');
    };
    function academicPath(which, target = child) {
        return role === 'parent' ? `/my-children/${id(target)}/${which}` : `/my-${which}`;
    }
    async function fetchScreen(next, page = 1, target = child) {
        clearAcademic();
        setScreen(next);
        if (next === 'overview' || next === 'notifications') return;
        if (next === 'institute-profile' && canEditWorkspaceProfile) {
            setData(await workspaceRead(orgId, workspaceProfilePath));
            return;
        }
        if (next === 'courses' && role === 'tutor') {
            setData(await workspaceRead(orgId, `/my-teaching-batches?page=${page}`));
            return;
        }
        if (role === 'parent' && !target) return;
        if (next === 'examinations') setData(await workspaceRead(orgId, `${academicPath('examinations', target)}?page=${page}`));
        if (next === 'finances') {
            const p = role === 'admin' ? '/finance-analytics' : academicPath('finances', target);
            const r = await workspaceRead(orgId, `${p}?page=${page}`);
            setData(role === 'admin' ? r.analytics : r.dashboard);
        }
    }
    // Revalidate guardian links before selecting any child. Never use an old
    // child ID after a workspace switch, failed request or revoked link.
    async function loadParentChildren(organizationId, preferred = '') {
        invalidateWorkspaceReads();
        setChildren([]);
        setChild('');
        clearAcademic();
        const result = await workspaceRead(organizationId, '/my-children');
        const available = result.children;
        const selected = available.find(row => row.studentMembershipId === preferred)
            ?? available[0];
        const target = selected?.studentMembershipId || '';
        setChildren(available);
        setChild(target);
        return target;
    }
    function navigate(next) {
        if (menuOpen) closeMenu();
        run(async () => {
            invalidateWorkspaceReads();
            clearAcademic();
            setScreen(next);
            const target = role === 'parent'
                ? await loadParentChildren(orgId, child)
                : '';
            await fetchScreen(next, 1, target);
        });
    }
    function saveInstituteProfile(values) {
        run(async () => {
            const saved = await workspaceWrite(orgId, workspaceProfilePath, 'PATCH', values);
            setData(saved);
            setProfileRevision(previous => previous + 1);
            toast.notify(`${workspaceProfileLabel} saved successfully.`);
        });
    }
    function openResult(exam) {
        run(async () => {
            setResult(null);
            const r = await workspaceRead(orgId, `${academicPath('examinations')}/${id(exam._id)}/result`);
            setResult(r.report);
        });
    }
    if (!user && view === 'landing') {
        return (
            <LinenLanding
                busy={busy}
                error={error}
                onSignIn={() => {
                    if (busy) return;
                    go('login');
                    window.scrollTo(0, 0);
                }}
                onJoin={selectedKind => {
                    if (busy || !Object.hasOwn(signupDesigns, selectedKind)) return;
                    setKind(selectedKind);
                    go('signup');
                    window.scrollTo(0, 0);
                }}
            />
        );
    }
    if (!user) return <main className="public">
        <header className="public-head">
            <Brand />
            <button
                className="outline"
                disabled={busy}
                onClick={() => go('landing')}
            >Home</button>
        </header>
        <section className={`auth auth-${view === 'signup' ? kind : 'login'}`}>
            <aside className="auth-brand role-auth-brand">
                <small className="eyebrow">
                    {view === 'signup' ? signupDesigns[kind].label : 'TUTORSPHERE STUDIO'}
                </small>
                <div className="auth-emblem" aria-hidden="true">
                    <NavIcon screen={view === 'signup' ? signupDesigns[kind].icon : 'courses'} />
                </div>
                <h1 ref={screenHeadingRef} tabIndex={-1}>
                    {view === 'signup' ? signupDesigns[kind].heading : 'Every learner matters.'}
                </h1>
                <h2 className="auth-emphasis">
                    {view === 'signup' ? signupDesigns[kind].emphasis : 'Learn. Teach. Grow.'}
                </h2>
                <p>
                    {view === 'signup' ? signupDesigns[kind].description : 'One account. A connected learning community.'}
                </p>
                {view === 'signup' && (
                    <ol className="auth-steps">
                        {signupDesigns[kind].steps.map(step => <li key={step}>{step}</li>)}
                    </ol>
                )}
            </aside>
            <div className="auth-main">
                {view === 'signup' && (
                    <fieldset className="signup-role-picker" disabled={busy}>
                        <legend>Choose how you want to join</legend>
                        {Object.entries(signupDesigns).map(([value, design]) => (
                            <button
                                key={value}
                                type="button"
                                aria-pressed={kind === value}
                                className="signup-role"
                                onClick={() => {
                                    setKind(value);
                                    setError('');
                                    setNotice('');
                                }}
                            >
                                <NavIcon screen={design.icon} />
                                <span>{design.label}</span>
                            </button>
                        ))}
                    </fieldset>
                )}
                <form
                    className="card form auth-form"
                    key={`${view}:${kind}`}
                    onSubmit={submitAuth}
                >
                    <h2>
                        {view === 'signup'
                            ? `${signupDesigns[kind].label} registration`
                            : ({
                                verify: 'Verify your email',
                                resend: 'Resend verification code',
                                forgot: 'Forgot your password?',
                                reset: 'Set a new password'
                            }[view] || 'Welcome back')}
                    </h2>
                    {error && <p role="alert" className="error">{error}</p>}
                    {notice && <p role="status">{notice}</p>}
                    {view === 'signup' && (
                        <>
                            <small>Create your account and optionally add your role-specific profile details.</small>
                            <div className="two">
                                <label>
                                    First name
                                    <input name="firstName" autoComplete="given-name" required minLength={2} maxLength={50} disabled={busy} />
                                </label>
                                <label>
                                    Last name
                                    <input name="lastName" autoComplete="family-name" required minLength={2} maxLength={50} disabled={busy} />
                                </label>
                            </div>
                            <SignupDetails kind={kind} busy={busy} />
                            <label className="check">
                                <input type="checkbox" required disabled={busy} />
                                I am 18 or older. Guardian-assisted minor registration is not available yet.
                            </label>
                        </>
                    )}
                    <label>
                        Email
                        <input
                            type="email"
                            name="email"
                            autoComplete="username"
                            defaultValue={view === 'verify' || view === 'resend'
                                ? verificationEmail
                                : view === 'forgot' || view === 'reset'
                                    ? recoveryEmail
                                    : ''}
                            required
                            maxLength={254}
                            disabled={busy}
                        />
                    </label>
                    {(view === 'verify' || view === 'reset') && (
                        <label>
                            {view === 'reset' ? 'Password reset code' : 'Verification code'}
                            <input
                                name="code"
                                aria-label={view === 'reset' ? 'Password reset code' : 'Verification code'}
                                aria-describedby="verification-code-help"
                                autoComplete="one-time-code"
                                autoCapitalize="none"
                                spellCheck={false}
                                required
                                minLength={6}
                                maxLength={6}
                                inputMode="numeric"
                                pattern="[0-9]{6}"
                                disabled={busy}
                            />
                            <small id="verification-code-help">Enter the six-digit OTP from your email. It expires after 10 minutes.</small>
                        </label>
                    )}
                    {view !== 'forgot' && (
                        <PasswordField
                            name="password"
                            label={view === 'reset' ? 'New password' : 'Password'}
                            autoComplete={view === 'signup' || view === 'reset'
                                ? 'new-password'
                                : 'current-password'}
                            minLength={view === 'signup' || view === 'reset' ? 8 : 1}
                            busy={busy}
                        />
                    )}
                    {(view === 'signup' || view === 'reset') && (
                        <PasswordField
                            name="confirm"
                            label="Confirm password"
                            autoComplete="new-password"
                            minLength={8}
                            busy={busy}
                        />
                    )}
                    <button className="primary" disabled={busy}>
                        {busy
                            ? 'Please wait…'
                            : view === 'signup'
                                ? signupDesigns[kind].action
                                : ({
                                    verify: 'Verify and activate',
                                    resend: 'Send new code',
                                    forgot: 'Send reset OTP',
                                    reset: 'Reset password'
                                }[view] || 'Sign in')}
                    </button>
                    {view === 'verify' && (
                        <button type="button" disabled={busy} onClick={() => go('resend')}>
                            Resend verification code
                        </button>
                    )}
                    {view === 'login' && (
                        <button type="button" disabled={busy} onClick={() => go('forgot')}>
                            Forgot password?
                        </button>
                    )}
                    {view === 'reset' && (
                        <button type="button" disabled={busy} onClick={() => go('forgot')}>
                            Request another reset code
                        </button>
                    )}
                    {view === 'login' && (
                        <button type="button" disabled={busy} onClick={() => go('verify')}>
                            Verify email
                        </button>
                    )}
                    <button
                        type="button"
                        className="outline"
                        disabled={busy}
                        onClick={() => go(view === 'login' ? 'signup' : 'login')}
                    >
                        {view === 'login' ? 'New here? Create an account' : 'Back to sign in'}
                    </button>
                </form>
            </div>
        </section>
    </main>;
    return <DeskActivity.Provider value={{
        busy,
        tryStart: tryStartDesk,
        finish: finishDesk
    }}>
        <div className="shell">
            <a className="ts-workspace-skip" href="#workspace-main">Skip to workspace content</a>
            <aside
                className={`side${menuOpen ? ' mobile-open' : ''}`}
                onKeyDown={event => {
                    if (menuOpen && event.key === 'Escape') {
                        event.preventDefault();
                        closeMenu();
                    }
                }}
            >
                <div className="sidebar-brand">
                    <Brand />
                    <button
                        type="button"
                        className="mobile-menu-toggle"
                        ref={menuButtonRef}
                        aria-expanded={menuOpen}
                        aria-controls="workspace-controls"
                        onClick={() => setMenuOpen(previous => !previous)}
                    >
                        {menuOpen ? 'Close menu' : 'Menu'}
                    </button>
                </div>
                <div className="workspace-controls" id="workspace-controls">
                    <label>Learning workspace<select
                            aria-label="Learning workspace"
                            value={orgId || ''}
                            disabled={busy}
                            onChange={e => selectWorkspace(e.target.value)}
                        >
                            <option value="">Choose workspace</option>
                            {orgs.map(o => <option key={o.organization._id} value={o.organization._id}>{o.organization.name}</option>)}
                        </select></label>
                    {workspace && <label>My role<select
                            aria-label="My role"
                            value={role}
                            disabled={busy}
                            onChange={e => selectWorkspace(orgId, e.target.value)}
                        >
                            {roleList(workspace.membership).map(r => <option key={r} value={r}>{roles[r]}</option>)}
                        </select></label>}
                    <nav id="workspace-navigation" aria-label="Workspace navigation">
                        {workspace && <small className="nav-section-label">LEARNING & TEACHING</small>}
                        {(workspace ? navigation.filter(([k]) => !['finances', 'fees-admin'].includes(k)) : []).map(([k, t]) => <button
                            key={k}
                            disabled={busy}
                            aria-current={screen === k ? 'page' : undefined}
                            onClick={() => navigate(k)}
                        >
                            <NavIcon screen={k} />
                            <span>{t}</span>
                            {k === 'notifications' && notificationFeed.data?.unreadCount > 0 && (
                                <span className="ts-notification-badge" aria-label={notificationFeed.data.unreadCount + ' unread notifications'}>
                                    {notificationFeed.data.unreadCount}
                                </span>
                            )}
                        </button>)}
                        {workspace && allowedFinance && <small className="nav-section-label nav-section-secondary">ADMINISTRATION</small>}
                        {canEditWorkspaceProfile && (
                            <button
                                disabled={busy}
                                aria-current={screen === 'institute-profile' ? 'page' : undefined}
                                onClick={() => navigate('institute-profile')}
                            >
                                <NavIcon screen="people" />
                                <span>{workspaceProfileLabel}</span>
                            </button>
                        )}
                        {(workspace ? navigation.filter(([k]) => ['finances', 'fees-admin'].includes(k)) : []).map(([k, t]) => (
                            <button
                                key={k}
                                disabled={busy}
                                aria-current={screen === k ? 'page' : undefined}
                                onClick={() => navigate(k)}
                            >
                                <NavIcon screen={k} />
                                <span>{t}</span>
                            </button>
                        ))}
                    </nav>
                    <button
                        className="side-link"
                        aria-current={screen === 'profile' ? 'page' : undefined}
                        disabled={busy}
                        onClick={openProfile}
                    >My profile</button>
                    <button
                        className="side-link"
                        disabled={busy}
                        onClick={() => run(async () => {
                            clearWorkspace();
                            await reloadAccount();
                        })}
                    >My workspaces & invitations</button>
                </div>
            </aside>
            <main className="content" id="workspace-main" tabIndex={-1} aria-busy={busy}>
                <header className="top">
                    <div>
                        <small className="eyebrow">
                            {workspace?.organization.name || 'YOUR LEARNING COMMUNITY'}
                        </small>
                        <h1 ref={screenHeadingRef} tabIndex={-1}>
                            {screen === 'profile' ? 'My profile' : screen === 'institute-profile' ? workspaceProfileLabel : workspace ? screen === 'overview' ? 'Dashboard' : navigation.find(([k]) => k === screen)?.[1] : 'Your workspaces'}
                        </h1>
                    </div>
                    <div className="row">
                        <div className="workspace-account">
                            <span className="account-avatar" aria-hidden="true">
                                {`${user.firstName?.[0] || ''}${user.lastName?.[0] || ''}`.toUpperCase()}
                            </span>
                            <div>
                                <strong>{name(user)}</strong>
                                <small>{workspace ? roles[role] : 'My account'}</small>
                            </div>
                        </div>
                        <button
                            className="outline"
                            disabled={busy}
                            onClick={() => run(async () => {
                                try {
                                    await logout();
                                } catch {
                                    throw new Error('Signed out locally, but server sign-out could not be confirmed. On a shared device, clear this site’s cookies before leaving.');
                                } finally {
                                    reset();
                                }
                            })}
                        >Sign out</button>
                    </div>
                </header>
                {error && <p className="error" role="alert">{error}</p>}
                {error && !busy && workspace && !data && (
                    screen === 'examinations' || screen === 'finances' ||
                    screen === 'institute-profile' || (screen === 'courses' && role === 'tutor')
                ) && (
                    <button type="button" onClick={() => {
                        screenHeadingRef.current?.focus();
                        navigate(screen);
                    }}>
                        Retry loading this page
                    </button>
                )}
                {awaitingScreenData && <TableSkeleton />}
                {appBusy && !awaitingScreenData && (
                    <p className="ts-request-status" role="status">
                        Updating workspace…
                    </p>
                )}
                {screen === 'profile' && profile ? (
                    <ProfileDesk
                        profile={profile}
                        busy={busy}
                        revision={profileRevision}
                        onSave={saveProfile}
                        onBack={() => run(async () => {
                            clearWorkspace();
                            await reloadAccount();
                        })}
                    />
                ) : !workspace ? <section className="stack">
                    <article className="hero workspace-welcome">
                        <div>
                            <small>YOUR LEARNING COMMUNITY</small>
                            <h2>Welcome, {user.firstName}.</h2>
                            <p>Choose a learning space to access your academic tools.</p>
                        </div>
                        <div className="welcome-orbit" aria-hidden="true">
                            <NavIcon screen="courses" />
                        </div>
                    </article>
                    <AccountOnboarding
                        roles={user.roles}
                        workspaceCount={orgs.length}
                        invitationCount={invites.length}
                        busy={busy}
                        onProfile={openProfile}
                    />
                    <article className="card stack">
                        <h2>My account roles</h2>
                        <p>{roleList(user).map(r => roles[r]).join(' · ')}</p>
                        <p>Account roles do not grant workspace membership or access to children.</p>
                        {['student', 'tutor', 'parent'].some(r => !user.roles.includes(r)) && (
                            <details>
                                <summary>Add another account role</summary>
                                <form
                                    className="form"
                                    onSubmit={event => {
                                        event.preventDefault();
                                        const form = event.currentTarget;
                                        const values = new FormData(form);
                                        const body = {
                                            role: values.get('newRole'),
                                            password: values.get('rolePassword'),
                                            adultConfirmed: values.get('adultConfirmed') === 'on'
                                        };
                                        form.reset();
                                        run(async () => {
                                            const result = await addMyAccountRole(body);
                                            setUser(previous => ({ ...previous, roles: result.roles }));
                                            toast.notify('Account role added. Ask a workspace administrator for an invitation.');
                                            await reloadAccount();
                                        });
                                    }}
                                >
                                    <label>
                                        Additional role
                                        <select name="newRole" required disabled={busy}>
                                            {['student', 'tutor', 'parent']
                                                .filter(r => !user.roles.includes(r))
                                                .map(r => <option key={r} value={r}>{roles[r]}</option>)}
                                        </select>
                                    </label>
                                    <PasswordField
                                        name="rolePassword"
                                        label="Confirm current password"
                                        autoComplete="current-password"
                                        busy={busy}
                                    />
                                    <label>
                                        <span>I confirm I am an adult and this role describes my account.</span>
                                        <input type="checkbox" name="adultConfirmed" required disabled={busy} />
                                    </label>
                                    <button className="primary" disabled={busy}>Add account role</button>
                                    <small>Requires verified email. Tutor status here is self-declared, not a verified qualification.</small>
                                </form>
                            </details>
                        )}
                    </article>
                    <section className="stack" aria-label="Available learning workspaces">
                        <div className="row">
                            <h2>My learning spaces</h2>
                            <button
                                disabled={busy}
                                onClick={() => run(reloadAccount)}
                            >Refresh workspaces</button>
                        </div>
                        {!orgs.length && <article className="card">
                            <h2>No learning spaces yet</h2>
                            <p>Accept an invitation from your tutor or centre, or create a teaching workspace if your account has the tutor role.</p>
                        </article>}
                        <div className="workspace-grid">
                            {orgs.map(({ organization, membership }) => (
                                <article className="card workspace-card" key={organization._id}>
                                    <div className="workspace-card-heading">
                                        <span className="workspace-emblem" aria-hidden="true">
                                            {organization.name.slice(0, 1).toUpperCase()}
                                        </span>
                                        <div>
                                            <small>{organization.type === 'solo' ? 'Independent teaching' : 'Learning institute'}</small>
                                            <h2>{organization.name}</h2>
                                        </div>
                                    </div>
                                    <small>Choose an authorized role</small>
                                    <div className="workspace-roles">
                                        {roleList(membership).map(r => (
                                            <button
                                                className="workspace-role-button"
                                                key={r}
                                                disabled={busy}
                                                onClick={() => selectWorkspace(organization._id, r)}
                                            >
                                                <NavIcon screen={r === 'student' ? 'courses' : r === 'tutor' ? 'assignments' : r === 'parent' ? 'people' : 'overview'} />
                                                <span>Open as {roles[r]}</span>
                                                <span aria-hidden="true">→</span>
                                            </button>
                                        ))}
                                    </div>
                                </article>
                            ))}
                        </div>
                    </section>
                    <article className="card">
                        <h2>Invitations</h2>
                        {!invites.length && <Empty>No pending invitations. Ask your tutor or learning centre to invite your registered email.</Empty>}
                        {invites.map(i => <div className="row item" key={i._id}>
                            <div>
                                <strong>{i.organizationId.name}</strong>
                                <small>{roles[i.role]} · expires {date(i.expiresAt)}</small>
                            </div>
                            <button
                                className="primary"
                                disabled={busy}
                                onClick={() => run(async () => {
                                    await acceptWorkspaceInvite(i._id);
                                    toast.notify('Invitation accepted. Choose your authorized workspace role.');
                                    setInvites(old => old.filter(x => x._id !== i._id));
                                    await reloadAccount();
                                })}
                            >Accept</button>
                        </div>)}
                    </article>
                    {user.roles.includes('tutor') && <details className="card workspace-create" open={!orgs.length}>
                        <summary>Start a teaching workspace</summary>
                        <form
                            className="form"
                            onSubmit={e => {
                                e.preventDefault();
                                const form = e.currentTarget,
                                    f = new FormData(form);
                                run(async () => {
                                    const type = f.get('type');
                                    const body = { name: f.get('name'), type };
                                    if (type === 'institute') {
                                        body.instituteProfile = optionalDetails(f, 'instituteProfile');
                                    }
                                    await createWorkspace(body);
                                    form.reset();
                                    setWorkspaceType('solo');
                                    toast.notify('Workspace created. Select it to continue.');
                                    await reloadAccount();
                                });
                            }}
                        >
                            <label>Workspace name<input
                                    name="name"
                                    minLength={2}
                                    maxLength={100}
                                    required
                                /></label>
                            <label>
                                Workspace type
                                <select
                                    name="type"
                                    value={workspaceType}
                                    onChange={event => setWorkspaceType(event.target.value)}
                                    disabled={busy}
                                >
                                    <option value="solo">Independent tutor</option>
                                    <option value="institute">Institute</option>
                                </select>
                            </label>
                            <small>
                                {workspaceType === 'solo'
                                    ? 'Teach independently, invite learners and parents, and manage your own batches.'
                                    : 'Manage learners, parents and additional teaching staff in a shared institute.'}
                            </small>
                            {workspaceType === 'institute' && (
                                <InstituteCreationDetails busy={busy} />
                            )}
                            <button className="primary" disabled={busy}>Create workspace</button>
                        </form>
                    </details>}
                </section> : <section className="stack">
                    {screen === 'overview' && (
                        <div className={`dashboard-heading dashboard-welcome dashboard-${role}`}>
                            <div className="dashboard-welcome-copy">
                                <small className="eyebrow">{roles[role]} / {workspace.organization.name}</small>
                                <h2>{role === 'admin' ? 'Lead your learning community.' : role === 'tutor' ? `Ready to teach, ${user.firstName}?` : role === 'parent' ? `Stay connected, ${user.firstName}.` : `Keep learning, ${user.firstName}.`}</h2>
                                <p>{role === 'admin' ? 'Organize courses, support educators and keep your learning space on track.' : role === 'tutor' ? 'See your batches, class sessions and assessment deadlines in one place.' : role === 'parent' ? 'Follow your authorized learner’s attendance, assignments and progress.' : 'Focus on your next assignment, attendance and academic progress.'}</p>
                                <button
                                    className="dashboard-hero-action"
                                    disabled={busy}
                                    onClick={() => navigate(role === 'admin' ? 'people' : role === 'tutor' ? 'attendance-admin' : role === 'parent' ? 'academic-progress' : 'assignments')}
                                >
                                    {role === 'admin' ? 'Manage people' : role === 'tutor' ? 'Open attendance' : role === 'parent' ? 'View learning progress' : 'My assignments'} <span aria-hidden="true">↗</span>
                                </button>
                            </div>
                            <div className="dashboard-welcome-aside">
                                <small>WORKSPACE OVERVIEW</small>
                                <strong>{new Intl.DateTimeFormat('en-IN', {
                                    weekday: 'long',
                                    day: 'numeric',
                                    month: 'long',
                                    timeZone: 'Asia/Kolkata'
                                }).format(new Date())}</strong>
                                <details className="dashboard-guide">
                                    <summary>Getting started</summary>
                                    <WorkspaceOnboarding
                                        role={role}
                                        canEditInstitute={canEditInstitute}
                                        busy={busy}
                                        navigate={navigate}
                                    />
                                </details>
                            </div>
                        </div>
                    )}
                    {role === 'parent' && <article className="card dashboard-toolbar">
                        <SearchableSelect
                            label="Linked child"
                            disabled={busy}
                            value={child}
                            placeholder="Select an authorized child"
                            options={children.map(c => [
                                c.studentMembershipId,
                                children.some(other => other.studentMembershipId !== c.studentMembershipId && name(other) === name(c))
                                    ? `${name(c)} · ${c.studentMembershipId}` : name(c)
                            ])}
                            onChange={c => {
                                run(async () => {
                                    const authorizedChild = await loadParentChildren(orgId, c);
                                    await fetchScreen(screen, 1, authorizedChild);
                                });
                            }}
                        />
                        <button type="button" disabled={busy} onClick={() => navigate(screen)}>
                            Refresh linked children
                        </button>
                        {!children.length && <small>{busy ? 'Checking authorized connections…' : error ? 'Connections could not be confirmed. Refresh linked children to check again.' : 'No active links. Use Guardian connections to request a verified relationship.'}</small>}
                    </article>}
                    {screen === 'courses' && role === 'tutor' && data && (
                        <article className="card">
                            <div className="row">
                                <h2>My assigned batches</h2>
                                <button disabled={busy} onClick={() => run(() => fetchScreen('courses'))}>
                                    Refresh
                                </button>
                            </div>
                            {!data.batches.length && <Empty>No active assigned batches on this page.</Empty>}
                            {data.batches.map(batch => (
                                <div className="item" key={batch._id}>
                                    <strong>{batch.name}</strong>
                                    <small>{batch.courseName || 'Course'} · {batch.code}</small>
                                    <p>{(batch.days || []).join(', ')} · {batch.startTime}–{batch.endTime} IST</p>
                                    <small>{batch.activeEnrollmentCount ?? 0} / {batch.capacity} learners</small>
                                </div>
                            ))}
                            <Pager data={data} busy={busy}
                                load={page => run(() => fetchScreen('courses', page))} />
                        </article>
                    )}
                    {screen === 'examinations' && data && <div className="exam-grid">
                        <article className="card">
                            <h2>Examination history</h2>
                            {!data.examinations.length && <Empty>No visible examinations on this page.</Empty>}
                            {data.examinations.map(e => <div className="item" key={e._id}>
                                <div className="row">
                                    <div>
                                        <strong>{e.title}</strong>
                                        <small>
                                            {e.status === 'results_published' ? 'Results published' : 'Scheduled'}
                                        </small>
                                    </div>
                                    {e.status === 'results_published' && <button
                                        className="primary"
                                        disabled={busy}
                                        onClick={() => openResult(e)}
                                    >View marks</button>}
                                </div>
                                {e.papers.map(p => <small key={p._id}>{p.subject} · {date(p.startAt)} · max {p.maxMarks}</small>)}
                            </div>)}
                            <Pager
                                data={data}
                                busy={busy}
                                load={p => run(() => fetchScreen(screen, p))}
                            />
                        </article>
                        {result ? <Marks report={result} /> : <article className="card">
                            <h2>Learning progress</h2>
                            <p>Select a published examination to see your subject-wise marks and next steps.</p>
                        </article>}
                    </div>}
                    {screen === 'finances' && data && <Finance
                        report={data}
                        role={role}
                        busy={busy}
                        load={p => run(() => fetchScreen(screen, p))}
                    />}
                    <AcademicModuleBoundary key={`${orgId}:${role}:${child}:${screen}`}>
                        <Suspense fallback={<TableSkeleton />}>
                            {screen === 'notifications' && <NotificationCentre
                                key={`${user._id}:${orgId}:${role}`}
                                orgId={orgId}
                                role={role}
                                feed={notificationFeed}
                                busy={busy}
                                tryStartDesk={tryStartDesk}
                                finishDesk={finishDesk}
                            />}
                            {screen === 'overview' && <LearningOverview
                                key={`${orgId}:${role}:${child}`}
                                orgId={orgId}
                                role={role}
                                child={child}
                                onExpired={expired}
                                navigate={navigate}
                                busy={busy}
                            />}
                            {screen === 'institute-profile' && canEditWorkspaceProfile && data?.profile && (
                                <InstituteProfileDesk
                                    key={`${orgId}:${profileRevision}`}
                                    profile={data.profile}
                                    busy={busy}
                                    onSave={saveInstituteProfile}
                                />
                            )}
                            {screen === 'courses' && role === 'admin' && <CoursesDesk
                                key={orgId}
                                orgId={orgId}
                                onExpired={expired}
                            />}
                            {((screen === 'guardian-requests' && learner) ||
                                (screen === 'people' && role === 'admin')) && <GuardianDesk
                                key={`${orgId}:${role}`}
                                orgId={orgId}
                                role={role}
                                onExpired={expired}
                            />}
                            {screen === 'people' && role === 'admin' && <PeopleDesk
                                key={orgId}
                                orgId={orgId}
                                onExpired={expired}
                                orgType={workspace.organization.type}
                            />}
                            {(['admin', 'tutor'].includes(role) && ['attendance-admin', 'assignments-admin', 'exams-admin'].includes(screen) || role === 'admin' && screen === 'fees-admin') && <TeachingDesk
                                key={`${orgId}:${role}:${screen}`}
                                orgId={orgId}
                                role={role}
                                screen={screen}
                                onExpired={expired}
                            />}
                            {learner && ['attendance', 'academic-progress', 'assignments'].includes(screen) && <LearnerDesk
                                key={`${orgId}:${role}:${child}:${screen}`}
                                orgId={orgId}
                                role={role}
                                child={child}
                                screen={screen}
                                onExpired={expired}
                            />}
                            {screen === 'finances' && data && learner && <LearnerInvoices
                                key={`${orgId}:${role}:${child}:${data.page}`}
                                orgId={orgId}
                                role={role}
                                child={child}
                                report={data}
                                onExpired={expired}
                            />}
                        </Suspense>
                    </AcademicModuleBoundary>
                </section>}
            </main>
        </div>
    </DeskActivity.Provider>;
}


export default function App() {
    return (
        <ToastProvider>
            <WorkspaceApp />
        </ToastProvider>
    );
}

