import { useEffect, useState } from 'react';
import { login, logout, restoreSession, listOrganizations, getOrganization } from './api';

export default function App() {
    const [user, setUser] = useState(null);
    const [workspaces, setWorkspaces] = useState([]);
    const [selected, setSelected] = useState(null);
    const [busy, setBusy] = useState(true);
    const [error, setError] = useState('');

    useEffect(() => {
        let cancelled = false;
        async function initialize() {
            try {
                const account = await restoreSession();
                if (cancelled) return;
                setUser(account);
                if (account) {
                    const items = await listOrganizations();
                    if (!cancelled) setWorkspaces(items);
                }
            } catch (err) {
                if (!cancelled) setError(err.message);
            } finally {
                if (!cancelled) setBusy(false);
            }
        }
        initialize();
        return () => { cancelled = true; };
    }, []);

    function reset() {
        setUser(null);
        setWorkspaces([]);
        setSelected(null);
    }

    async function run(action) {
        setBusy(true);
        setError('');
        try {
            await action();
        } catch (err) {
            if (err.status === 401) reset();
            setError(err.message);
        } finally {
            setBusy(false);
        }
    }

    function handleLogin(event) {
        event.preventDefault();
        const form = event.currentTarget;
        const fields = new FormData(form);
        const email = fields.get('email');
        const password = fields.get('password');
        form.reset();
        run(async () => {
            const account = await login(email, password);
            setUser(account);
            setSelected(null);
            setWorkspaces(await listOrganizations());
        });
    }

    return (
        <main className="shell">
            <header>
                <div><small>LEARNING WORKSPACE</small><h1>TutorSphere</h1></div>
                {user && <button disabled={busy} onClick={() => run(async () => {
                    await logout();
                    reset();
                })}>Sign out</button>}
            </header>
            {error && <p className="error" role="alert">{error}</p>}
            {busy && <p role="status">Working…</p>}
            {!user ? (
                <form className="panel login" onSubmit={handleLogin}>
                    <h2>Sign in</h2>
                    <label>Email<input name="email" type="email" autoComplete="username" required /></label>
                    <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
                    <button disabled={busy} type="submit">Sign in</button>
                </form>
            ) : (
                <>
                    <h2>Welcome, {user.firstName}</h2>
                    <p>Choose your workspace. Global roles: {user.roles.join(', ')}</p>
                    <button disabled={busy} onClick={() => run(async () => {
                        setSelected(null);
                        setWorkspaces(await listOrganizations());
                    })}>Reload workspaces</button>
                    {!workspaces.length && <p className="panel">No active workspaces.</p>}
                    <div className="workspace-grid">
                        {workspaces.map(({ organization, membership }) => (
                            <button className="panel workspace" key={organization._id}
                                disabled={busy} aria-pressed={selected?.organization._id === organization._id}
                                onClick={() => run(async () => {
                                    setSelected(null);
                                    setSelected(await getOrganization(organization._id));
                                })}>
                                <strong>{organization.name}</strong>
                                <span>{organization.type}</span>
                                <span>Roles: {membership.roles.join(', ')}</span>
                            </button>
                        ))}
                    </div>
                    {selected && <section className="panel">
                        <small>SELECTED WORKSPACE</small>
                        <h2>{selected.organization.name}</h2>
                        <p>Verified roles: {selected.membership.roles.join(', ')}</p>
                        <p>{selected.membership.roles.includes('admin') ? 'Administrator workspace' : 'Member workspace'}</p>
                    </section>}
                </>
            )}
        </main>
    );
}
