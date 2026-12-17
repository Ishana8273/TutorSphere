import { useEffect, useState } from 'react';
import { workspaceRead } from '../../api';
import './notifications.css';

const LABELS = {
    assignments: 'Assignments and feedback',
    attendance: 'Attendance',
    examinations: 'Examinations and results',
    announcements: 'Announcements',
    reminders: 'Assignment deadline reminders'
};
const ROLES = { student: 'Students', parent: 'Guardians', tutor: 'Tutors', admin: 'Administrators' };
const date = value => new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata'
}).format(new Date(value));

function Preferences({ values, disabled, save }) {
    const [draft, setDraft] = useState(values);
    return (
        <form className="ts-notification-preferences" onSubmit={event => {
            event.preventDefault();
            save(draft);
        }}>
            <h3>Notification preferences</h3>
            {Object.entries(LABELS).map(([key, label]) => (
                <label key={key} className="ts-notification-check">
                    <input type="checkbox" checked={draft[key]} disabled={disabled}
                        onChange={event => setDraft(previous => ({
                            ...previous, [key]: event.target.checked
                        }))} />
                    {label}
                </label>
            ))}
            <p>Guardian connection updates always remain enabled.</p>
            <button type="submit" disabled={disabled}>Save preferences</button>
        </form>
    );
}

function Announcements({ orgId, role, disabled, act, write }) {
    const [data, setData] = useState(null);
    const [error, setError] = useState('');
    const [revision, setRevision] = useState(0);
    const [batchId, setBatchId] = useState('');
    const [selected, setSelected] = useState(['student', 'parent']);
    const [title, setTitle] = useState('');
    const [body, setBody] = useState('');
    // Keep request ID stable even after a failed response. Server safely
    // replays the identical request; edits generate a new intentional ID.
    const [requestId, setRequestId] = useState(() => crypto.randomUUID());
    const roleChoices = role === 'admin' ? Object.keys(ROLES) : ['student', 'parent'];

    useEffect(() => {
        let active = true;
        const timer = window.setTimeout(async () => {
            setData(null);
            setError('');
            try {
                const [manage, list] = await Promise.all([
                    workspaceRead(orgId, '/notifications/announcements?role=' + role, { fresh: true }),
                    workspaceRead(orgId, role === 'admin' ? '/batches' : '/my-teaching-batches', { fresh: true })
                ]);
                if (active) setData({ ...manage, batches: list.batches });
            } catch (failure) {
                if (active) setError(failure.message);
            }
        }, 0);
        return () => {
            active = false;
            clearTimeout(timer);
        };
    }, [orgId, role, revision]);

    function edit(setter, value) {
        setter(value);
        setRequestId(crypto.randomUUID());
    }

    async function publish(event) {
        event.preventDefault();
        if (!selected.length || (role === 'tutor' && !batchId)) return;
        if (!window.confirm('Publish this announcement to the selected current audience?')) return;
        await act(async () => {
            await write('/announcements', 'POST', {
                title, body, requestId, batchId: batchId || null, audienceRoles: selected
            });
            setTitle('');
            setBody('');
            setRequestId(crypto.randomUUID());
            setRevision(value => value + 1);
        });
    }

    return (
        <section className="ts-notification-staff">
            <h3>Announcements</h3>
            {error && <p role="alert">{error}</p>}
            <button type="button" disabled={disabled} onClick={() => setRevision(value => value + 1)}>
                Refresh announcements
            </button>
            {!data && !error && <p role="status">Loading announcements…</p>}
            {data && <>
                <form onSubmit={publish} className="ts-notification-compose">
                    <label>Audience batch
                        <select value={batchId} required={role === 'tutor'} disabled={disabled}
                            onChange={event => edit(setBatchId, event.target.value)}>
                            <option value="">{role === 'admin' ? 'All workspace members' : 'Choose assigned batch'}</option>
                            {data.batches.map(batch => (
                                <option key={batch._id} value={batch._id}>{batch.name} ({batch.code})</option>
                            ))}
                        </select>
                    </label>
                    <fieldset disabled={disabled}>
                        <legend>Recipient roles</legend>
                        {roleChoices.map(value => (
                            <label className="ts-notification-check" key={value}>
                                <input type="checkbox" checked={selected.includes(value)}
                                    onChange={event => edit(setSelected, event.target.checked
                                        ? [...selected, value] : selected.filter(item => item !== value))} />
                                {ROLES[value]}
                            </label>
                        ))}
                    </fieldset>
                    <label>Title
                        <input value={title} minLength={3} maxLength={120} required disabled={disabled}
                            onChange={event => edit(setTitle, event.target.value)} />
                    </label>
                    <label>Message
                        <textarea value={body} rows={4} maxLength={1500} required disabled={disabled}
                            onChange={event => edit(setBody, event.target.value)} />
                    </label>
                    <p>Do not include private learner information, credentials or payment details.</p>
                    <button className="primary" type="submit"
                        disabled={disabled || !selected.length || (role === 'tutor' && !batchId)}>
                        Publish announcement
                    </button>
                </form>
                <h4>Published announcements</h4>
                {!data.announcements.length && <p>No announcements yet.</p>}
                {data.announcements.map(row => (
                    <article key={row._id} className="ts-notification-item">
                        <div>
                            <strong>{row.title}</strong>
                            <p>{row.body}</p>
                            <small>{row.status} · {date(row.createdAt)}</small>
                        </div>
                        {row.status === 'active' && <button type="button" disabled={disabled}
                            onClick={() => {
                                if (!window.confirm('Archive this announcement for all recipients?')) return;
                                act(async () => {
                                    await write('/announcements/' + row._id + '/archive', 'PATCH', {});
                                    setRevision(value => value + 1);
                                });
                            }}>Archive</button>}
                    </article>
                ))}
                {data.limited && <p>Showing the most recent 100 announcements.</p>}
            </>}
        </section>
    );
}

export default function NotificationCentre({ orgId, role, feed, busy, tryStartDesk, finishDesk }) {
    const [error, setError] = useState('');
    const [message, setMessage] = useState('');
    const [writing, setWriting] = useState(false);
    const [tab, setTab] = useState('feed');
    const [preferenceDraft, setPreferenceDraft] = useState(null);
    const disabled = busy || writing;
    const { data } = feed;

    async function act(fn) {
        if (disabled || !tryStartDesk()) return;
        setWriting(true);
        setError('');
        setMessage('');
        try {
            await fn();
            setMessage('Saved successfully.');
        } catch (failure) {
            setError(failure.message);
            feed.reload();
        } finally {
            setWriting(false);
            finishDesk();
        }
    }

    return (
        <article className="card ts-notification-centre">
            <header>
                <div>
                    <h2>Notification centre</h2>
                    <p>Academic updates for your current workspace role.</p>
                </div>
                <button type="button" disabled={disabled} onClick={feed.reload}>Refresh</button>
            </header>
            <div className="ts-notification-tabs" aria-label="Notification views">
                <button type="button" aria-pressed={tab === 'feed'} onClick={() => setTab('feed')}>Activity</button>
                <button type="button" aria-pressed={tab === 'preferences'} disabled={!data?.preferences}
                    onClick={() => {
                        setPreferenceDraft(data.preferences);
                        setTab('preferences');
                    }}>Preferences</button>
                {['admin', 'tutor'].includes(role) && <button type="button"
                    aria-pressed={tab === 'announcements'} onClick={() => setTab('announcements')}>Announcements</button>}
            </div>
            {error && <p role="alert">{error}</p>}
            {message && <p role="status">{message}</p>}
            {feed.error && <p role="alert">{feed.error}</p>}
            {tab === 'feed' && <>
                <div className="ts-notification-toolbar">
                    <button type="button" aria-pressed={!feed.unread}
                        onClick={() => feed.choose(1, false)}>All</button>
                    <button type="button" aria-pressed={feed.unread}
                        onClick={() => feed.choose(1, true)}>Unread</button>
                    <button type="button" disabled={disabled || !data?.unreadCount}
                        onClick={() => act(() => feed.write('/read-all', 'PATCH', {}))}>Mark all as read</button>
                </div>
                {feed.loading && !feed.error && <p role="status">Checking recent activity…</p>}
                {data && <>
                    <p className="ts-notification-count" role="status">{data.unreadCount} unread · last {data.windowDays} days</p>
                    {!data.notifications.length && <p>No notifications in this view.</p>}
                    {data.notifications.map(row => (
                        <article className="ts-notification-item" key={row.key}>
                            <span className={row.readAt ? 'ts-read-dot' : 'ts-unread-dot'} aria-hidden="true" />
                            <div>
                                <small>{row.category === 'connections' ? 'Guardian connections' : LABELS[row.category]}</small>
                                <strong>{row.title}</strong>
                                <p>{row.body}</p>
                                <small>{date(row.createdAt)} · {row.readAt ? 'Read' : 'Unread'}</small>
                            </div>
                            {!row.readAt && <button type="button" disabled={disabled}
                                onClick={() => act(() => feed.write('/read', 'PATCH', { keys: [row.key] }))}>Mark read</button>}
                        </article>
                    ))}
                    <div className="ts-notification-toolbar">
                        <button type="button" disabled={disabled || feed.page === 1}
                            onClick={() => feed.choose(feed.page - 1, feed.unread)}>Previous</button>
                        <span>Page {feed.page}</span>
                        <button type="button" disabled={disabled || !data.hasMore}
                            onClick={() => feed.choose(feed.page + 1, feed.unread)}>Next</button>
                    </div>
                    {data.limited && <p>Activity is limited to the most recent updates (up to 100).</p>}
                </>}
            </>}
            {tab === 'preferences' && preferenceDraft && <Preferences
                key={JSON.stringify(preferenceDraft)} values={preferenceDraft} disabled={disabled || !data}
                save={values => act(async () => {
                    await feed.write('/preferences', 'PATCH', values);
                    setPreferenceDraft(values);
                })} />}
            {tab === 'announcements' && ['admin', 'tutor'].includes(role) && <Announcements
                orgId={orgId} role={role} disabled={disabled} act={act} write={feed.write} />}
        </article>
    );
}
