
import { useEffect, useRef, useState } from 'react';

import {
    login,
    logout,
    restoreSession,
    listOrganizations,
    getOrganization,
    readWorkspace
} from './api';


const roleNames = {
    admin: 'Administrator',
    tutor: 'Tutor',
    student: 'Student',
    parent: 'Parent'
};


const rolesFor = membership =>
    Object.keys(roleNames).filter(
        role => membership.roles.includes(role)
    );


const currency = new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR'
});


const money = paise => currency.format(paise / 100);

const titleCase = value => value.replaceAll('_', ' ');


// FINANCIAL DASHBOARD COMPONENT

export function FinancePanel({
    report,
    role,
    busy,
    onPage
}) {

    const s = report.summary;

    const rows = role === 'admin'
        ? report.batches
        : report.invoices;

    const rate = s.payableAmountPaise
        ? (
            s.amountPaidPaise /
            s.payableAmountPaise * 100
        ).toFixed(2)
        : null;


    return (
        <section aria-label="Financial overview">

            <p className="muted">
                As of {report.asOfDate} · IST · Recorded payments
            </p>

            <div className="metric-grid">

                {[
                    ['Gross invoiced', s.totalAmountPaise],
                    ['Discounts', s.discountAmountPaise],
                    ['Net payable', s.payableAmountPaise],
                    ['Payments recorded', s.amountPaidPaise],
                    ['Outstanding', s.balancePaise],
                    ['Overdue', s.overdueAmountPaise]

                ].map(([label, value]) => (

                    <article className="card metric" key={label}>

                        <span className="muted">{label}</span>

                        <strong>{money(value)}</strong>

                    </article>

                ))}

            </div>


            <article className="card collection">

                <div className="section-head">

                    <h2>Collection progress</h2>

                    <strong>
                        {rate === null ? '—' : `${rate}%`}
                    </strong>

                </div>

                <progress
                    aria-label="Payment completion"
                    max={s.payableAmountPaise || 1}
                    value={s.amountPaidPaise}
                />

                <p className="muted">
                    {s.invoiceCount} invoices ·
                    {' '}{s.paidInvoiceCount} paid ·
                    {' '}{s.partiallyPaidInvoiceCount} partial ·
                    {' '}{s.unpaidInvoiceCount} unpaid
                </p>

                <p>
                    Next outstanding due:{' '}
                    <strong>
                        {s.nextOutstandingDueDate || 'None'}
                    </strong>
                </p>

            </article>


            {role === 'admin' && (

                <article className="card">

                    <h2>Payment methods</h2>

                    {report.paymentMethods.map(m => (

                        <div className="data-row" key={m.method}>

                            <span className="capitalize">

                                {titleCase(m.method)}{' '}

                                <small>({m.paymentCount})</small>

                            </span>

                            <strong>{money(m.amountPaise)}</strong>

                        </div>

                    ))}

                </article>

            )}


            <article className="card">

                <h2>
                    {role === 'admin'
                        ? 'Batch breakdown'
                        : 'Invoices'}
                </h2>

                {!rows.length && (
                    <p className="muted">
                        No records on this page.
                    </p>
                )}


                {rows.map(row => (

                    <div
                        className="data-row record"
                        key={row.batchId && role === 'admin'
                            ? row.batchId
                            : row.invoiceId}
                    >

                        <div>

                            <strong>
                                {role === 'admin'
                                    ? row.batchName
                                    : row.feeName}
                            </strong>

                            <p className="muted capitalize">

                                {role === 'admin'
                                    ? `${row.batchCode} · ${row.batchStatus}`
                                    : `${row.billingPeriod || 'One-time fee'} · ${titleCase(row.status)}`}

                            </p>

                        </div>


                        <div className="amount">

                            <small>Outstanding</small>

                            <strong>

                                {money(
                                    role === 'admin'
                                        ? row.summary.balancePaise
                                        : row.balancePaise
                                )}

                            </strong>

                        </div>

                    </div>

                ))}


                <div className="pagination">

                    <button
                        className="secondary"
                        disabled={busy || report.page <= 1}
                        onClick={() => onPage(report.page - 1)}
                    >
                        Previous
                    </button>

                    <span>Page {report.page}</span>

                    <button
                        className="secondary"
                        disabled={busy || !report.hasMore}
                        onClick={() => onPage(report.page + 1)}
                    >
                        Next
                    </button>

                </div>

            </article>

        </section>
    );
}



// MAIN APPLICATION

export default function App() {

    const [user, setUser] = useState(null);

    const [workspaces, setWorkspaces] = useState([]);

    const [selected, setSelected] = useState(null);

    const [role, setRole] = useState('');

    const [screen, setScreen] = useState('overview');

    const [children, setChildren] = useState([]);

    const [childId, setChildId] = useState('');

    const [report, setReport] = useState(null);

    const [busy, setBusy] = useState(true);

    const [error, setError] = useState('');

    const running = useRef(true);


    // Restore authenticated session

    useEffect(() => {

        let cancelled = false;

        async function initialize() {

            try {

                const account = await restoreSession();

                if (cancelled) return;

                setUser(account);

                if (account) {

                    const items = await listOrganizations();

                    if (!cancelled) {
                        setWorkspaces(items);
                    }

                }

            } catch (err) {

                if (!cancelled) {

                    if (err.status === 401) {
                        setUser(null);
                    }

                    setError(err.message);

                }

            } finally {

                if (!cancelled) {

                    running.current = false;

                    setBusy(false);

                }

            }
        }

        initialize();

        return () => {
            cancelled = true;
        };

    }, []);


    // Clear financial data

    function clearReport() {

        setReport(null);

        setChildren([]);

        setChildId('');

    }


    // Clear selected workspace

    function clearWorkspace() {

        setSelected(null);

        setRole('');

        setScreen('overview');

        clearReport();

    }


    // Reset application after logout

    function reset() {

        setUser(null);

        setWorkspaces([]);

        clearWorkspace();

    }


    // Shared asynchronous action handler

    async function run(action) {

        if (running.current) return;

        running.current = true;

        setBusy(true);

        setError('');

        try {

            await action();

        } catch (err) {

            if (err.status === 401) {
                reset();
            }

            setError(err.message);

        } finally {

            running.current = false;

            setBusy(false);

        }

    }


    // Login form submission

    function handleLogin(event) {

        event.preventDefault();

        const form = event.currentTarget;

        const fields = new FormData(form);

        form.reset();

        run(async () => {

            const account = await login(

                fields.get('email'),

                fields.get('password')

            );

            clearWorkspace();

            setUser(account);

            setWorkspaces(await listOrganizations());

        });

    }


    // Verify organization and select workspace

    function selectWorkspace(id) {

        run(async () => {

            clearWorkspace();

            if (!id) return;

            const workspace = await getOrganization(id);

            setSelected(workspace);

            setRole(
                rolesFor(workspace.membership)[0] || ''
            );

        });

    }


    // Load role-specific financial information

    async function loadFinance(targetChild = '', page = 1) {

        setReport(null);

        const base = role === 'admin'

            ? '/finance-analytics'

            : role === 'student'

                ? '/my-finances'

                : `/my-children/${encodeURIComponent(targetChild)}/finances`;


        const data = await readWorkspace(

            selected.organization._id,

            `${base}?page=${page}`

        );


        setReport(

            role === 'admin'

                ? data.analytics

                : data.dashboard

        );

    }


    // Open financial dashboard

    function openFinance() {

        run(async () => {

            clearReport();

            setScreen('finance');

            if (role === 'parent') {

                const data = await readWorkspace(

                    selected.organization._id,

                    '/my-children'

                );

                setChildren(data.children);

            } else {

                await loadFinance();

            }

        });

    }



    // SIGN-IN SCREEN

    if (!user) {

        return (

            <main className="login-layout">

                <section className="login-brand">

                    <span className="eyebrow">
                        TUTORSPHERE
                    </span>

                    <h1>Learning, organized.</h1>

                    <p>
                        One workspace for teaching, progress and fees.
                    </p>

                </section>


                <section className="login-side">

                    <form
                        className="card login-card"
                        onSubmit={handleLogin}
                    >

                        <span className="eyebrow">
                            WELCOME BACK
                        </span>

                        <h2>Sign in to your account</h2>

                        {error && (

                            <p className="error" role="alert">
                                {error}
                            </p>

                        )}


                        <label>

                            Email

                            <input
                                name="email"
                                type="email"
                                autoComplete="username"
                                required
                                disabled={busy}
                            />

                        </label>


                        <label>

                            Password

                            <input
                                name="password"
                                type="password"
                                autoComplete="current-password"
                                required
                                disabled={busy}
                            />

                        </label>


                        <button disabled={busy} type="submit">

                            {busy ? 'Please wait…' : 'Sign in'}

                        </button>

                    </form>

                </section>

            </main>

        );

    }


    const financeAllowed = [

        'admin',

        'student',

        'parent'

    ].includes(role);



    // AUTHENTICATED WORKSPACE

    return (

        <div className="app-layout">

            <aside className="sidebar">

                <div className="brand">

                    TutorSphere

                    <span>WORKSPACE</span>

                </div>


                <label>

                    Organization

                    <select
                        disabled={busy}
                        value={selected?.organization._id || ''}
                        onChange={e =>
                            selectWorkspace(e.target.value)
                        }
                    >

                        <option value="">
                            Choose a workspace
                        </option>

                        {workspaces.map(({ organization }) => (

                            <option
                                key={organization._id}
                                value={organization._id}
                            >

                                {organization.name}

                            </option>

                        ))}

                    </select>

                </label>


                {selected && (

                    <label>

                        Workspace role

                        <select
                            disabled={busy}
                            value={role}
                            onChange={e => {

                                setRole(e.target.value);

                                setScreen('overview');

                                clearReport();

                                setError('');

                            }}
                        >

                            {rolesFor(selected.membership).map(r => (

                                <option key={r} value={r}>

                                    {roleNames[r]}

                                </option>

                            ))}

                        </select>

                    </label>

                )}


                <nav aria-label="Workspace navigation">

                    <button
                        disabled={busy}
                        aria-current={screen === 'overview'
                            ? 'page'
                            : undefined}
                        onClick={() => {

                            setScreen('overview');

                            clearReport();

                            setError('');

                        }}
                    >
                        Overview
                    </button>


                    {selected && financeAllowed && (

                        <button
                            disabled={busy}
                            aria-current={screen === 'finance'
                                ? 'page'
                                : undefined}
                            onClick={openFinance}
                        >

                            Finances

                        </button>

                    )}

                </nav>


                <button
                    className="sidebar-action"
                    disabled={busy}
                    onClick={() => run(async () => {

                        clearWorkspace();

                        setWorkspaces(
                            await listOrganizations()
                        );

                    })}
                >

                    Reload workspaces

                </button>

            </aside>



            <main className="main-content" aria-busy={busy}>

                <header className="topbar">

                    <div>

                        <span className="eyebrow">

                            {selected?.organization.name ||
                                'MY WORKSPACES'}

                        </span>

                        <h1>

                            {screen === 'finance'
                                ? 'Finances'
                                : 'Overview'}

                        </h1>

                    </div>


                    <div className="account">

                        <span>

                            {user.firstName} {user.lastName}

                        </span>


                        <button
                            className="secondary"
                            disabled={busy}
                            onClick={() => run(async () => {

                                await logout();

                                reset();

                            })}
                        >

                            Sign out

                        </button>

                    </div>

                </header>


                {error && (

                    <p className="error" role="alert">

                        {error}

                    </p>

                )}


                {busy && (

                    <p role="status" className="muted">

                        Loading…

                    </p>

                )}


                {!selected && (

                    <article className="card">

                        <h2>Welcome, {user.firstName}</h2>

                        <p>

                            {workspaces.length

                                ? 'Choose an organization to open its workspace.'

                                : 'No active workspaces found. Reload to check again.'}

                        </p>

                    </article>

                )}


                {selected && screen === 'overview' && (

                    <article className="card welcome">

                        <span className="eyebrow">

                            {roleNames[role] || 'Member'} workspace

                        </span>

                        <h2>

                            {selected.organization.name}

                        </h2>

                        <p className="muted">

                            Organization type: {selected.organization.type}

                            {' · '}

                            Verified roles: {selected.membership.roles.join(', ')}

                        </p>


                        {financeAllowed ? (

                            <button
                                disabled={busy}
                                onClick={openFinance}
                            >

                                Open financial overview

                            </button>

                        ) : (

                            <p>

                                Teaching tools will be connected in a later stage.

                            </p>

                        )}

                    </article>

                )}


                {selected &&
                    screen === 'finance' &&
                    financeAllowed && (

                    <>

                        <div className="section-head">

                            <h2>

                                {role === 'admin'

                                    ? 'Organization finances'

                                    : role === 'parent'

                                        ? 'Child finances'

                                        : 'My finances'}

                            </h2>

                            <button
                                className="secondary"
                                disabled={busy}
                                onClick={openFinance}
                            >

                                Reload

                            </button>

                        </div>


                        {role === 'parent' && (

                            <label className="card">

                                Linked child

                                <select
                                    disabled={busy}
                                    value={childId}
                                    onChange={e => {

                                        const id = e.target.value;

                                        run(async () => {

                                            setChildId(id);

                                            setReport(null);

                                            if (id) {
                                                await loadFinance(id);
                                            }

                                        });

                                    }}
                                >

                                    <option value="">

                                        Choose a linked child

                                    </option>

                                    {children.map(c => (

                                        <option
                                            key={c.studentMembershipId}
                                            value={c.studentMembershipId}
                                        >

                                            {c.firstName} {c.lastName}

                                        </option>

                                    ))}

                                </select>


                                {!children.length && !busy && (

                                    <small>

                                        No active linked children found.

                                    </small>

                                )}

                            </label>

                        )}


                        {report && (

                            <FinancePanel
                                report={report}
                                role={role}
                                busy={busy}
                                onPage={page =>
                                    run(() =>
                                        loadFinance(childId, page)
                                    )
                                }
                            />

                        )}

                    </>

                )}

            </main>

        </div>

    );

}
