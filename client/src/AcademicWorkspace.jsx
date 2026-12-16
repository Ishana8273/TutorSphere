import {
    useContext,
    useEffect,
    useRef,
    useState
} from 'react';
import { DeskActivity } from './DeskActivity';
import { workspaceRead, workspaceWrite } from './api';
const enc = encodeURIComponent;
const pathId = value => enc(value);
const label = value => String(value ?? '').replaceAll('_', ' ');
const istMonth = () => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit'
    }).formatToParts(new Date()).map(x => [x.type, x.value]));
    return `${p.year}-${p.month}`;
};
const utc = value => new Date(`${value}:00+05:30`).toISOString();
const local = value => value ? new Date(new Date(value).getTime() + 19800000).toISOString().slice(0, 16) : '';
const fmt = value => new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR'
}).format(value / 100);
const paise = v => {
    if (!/^\d+(\.\d{1,2})?$/.test(v)) throw Error('Enter a valid amount with up to two decimal places.');
    const [a, b = ''] = v.split('.');
    const n = Number(a) * 100 + Number(b.padEnd(2, '0'));
    if (!Number.isSafeInteger(n)) throw Error('Amount too large.');
    return n;
};
const days = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const asOptions = (rows, getLabel) => rows.map(r => [r._id, getLabel(r)]);
const memberName = m => `${m.roles.join(' / ')} · ${m._id}`;
const text = (name, title, value = '', extra = {}) => ({
    name,
    title,
    value,
    ...extra
});
const choice = (name, title, options, value = '', extra = {}) => ({
    name,
    title,
    options,
    value,
    ...extra
});
const number = (name, title, value = 1, max = 1000, min = 1) => text(name, title, value, {
    type: 'number',
    min,
    max,
    step: 1
});
const dateTime = (name, title, value = '') => text(name, title, local(value), {
    type: 'datetime-local'
});

function Field({
    field
}) {
    const {
        name,
        title,
        value = '',
        options,
        type = 'text',
        optional,
        ...rest
    } = field;
    return <label>
        {title}
        {options ? <select
            name={name}
            defaultValue={value}
            required={!optional}
        >
            <option value="">
                {optional ? 'None' : 'Select…'}
            </option>
            {options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
        </select> : type === 'textarea' ? <textarea
            name={name}
            defaultValue={value}
            required={!optional}
            rows={4}
            {...rest}
        /> : <input
            name={name}
            type={type}
            defaultValue={value}
            required={!optional}
            {...rest}
        />}
    </label>;
}

function Form({
    title,
    fields,
    submit,
    busy,
    button = 'Save',
    children
}) {
    return <form
        className="card work-form"
        onSubmit={e => {
            e.preventDefault();
            const f = e.currentTarget;
            submit(new FormData(f), f);
        }}
    >
        <h2>{title}</h2>
        <fieldset disabled={busy}>
            {fields.map(f => <Field key={f.name} field={f} />)}
            {children}
            <button className="primary" type="submit">{button}</button>
        </fieldset>
    </form>;
}

function State({
    busy,
    error,
    notice
}) {
    return <>
        {busy && <p role="status">Working…</p>}
        {error && <p role="alert" className="error">{error}</p>}
        {notice && <p role="status" className="success-note">{notice}</p>}
    </>;
}

function Rows({
    title,
    rows,
    render
}) {
    return <article className="card">
        <h2>{title}</h2>
        {!rows.length ? <p className="empty">No records found.</p> : rows.map(render)}
    </article>;
}

function Row({
    title,
    meta,
    children
}) {
    return <div className="item work-row">
        <div>
            <strong>{title}</strong>
            <small>{meta}</small>
        </div>
        <div className="row">{children}</div>
    </div>;
}

function Pages({
    data,
    page,
    busy,
    change
}) {
    return data?.page !== undefined ? <div className="pager">
        <button disabled={busy || page <= 1} onClick={() => change(page - 1)}>Previous</button>
        <small>Page {page}</small>
        <button disabled={busy || !data.hasMore} onClick={() => change(page + 1)}>Next</button>
    </div> : null;
}
// A mounted desk has a single in-flight action; reads are never displayed after scope changes.

function useDesk(orgId, onExpired) {
    const activity = useContext(DeskActivity);
    const [busy, setBusy] = useState(false),
        [error, setError] = useState(''),
        [notice, setNotice] = useState('');
    const active = useRef(true),
        lock = useRef(false);
    useEffect(() => {
        active.current = true;
        return () => {
            active.current = false;
        };
    }, []);
    const read = p => workspaceRead(orgId, p);
    async function run(fn) {
        if (lock.current || activity?.busy) {
            return;
        }

        if (activity && !activity.tryStart()) {
            return;
        }

        lock.current = true;
        setBusy(true);
        setError('');
        setNotice('');
        try {
            await fn();
        } catch (e) {
            if (active.current) {
                if (e.status === 401) onExpired();else setError(e.message || 'Request failed.');
            }
        } finally {
            lock.current = false;
            activity?.finish();
            if (active.current) setBusy(false);
        }
    }
    async function write(p, method, body, refresh) {
        await workspaceWrite(orgId, p, method, body);
        if (!active.current) return;
        setNotice('Saved successfully.');
        try {
            await refresh?.();
        } catch (e) {
            if (e.status === 401) throw e;
            setError('Saved, but refresh failed. Reload before making another change. ' + e.message);
        }
    }
    return {
        busy: busy || Boolean(activity?.busy),
        error,
        notice,
        run,
        read,
        write
    };
}

function Confirm({
    children,
    onClick,
    busy
}) {
    return <button disabled={busy} onClick={() => {
        if (window.confirm('Confirm: ' + children + '?')) onClick();
    }}>{children}</button>;
}
const val = (f, k) => String(f.get(k) ?? '').trim();
const courseFields = c => [
    text('name', 'Course name', c?.name, {
        minLength: 2,
        maxLength: 100
    }),
    text('code', 'Course code', c?.code, {
        pattern: '[A-Za-z0-9][A-Za-z0-9_\\-]{1,19}'
    }),
    text('description', 'Description', c?.description, {
        type: 'textarea',
        optional: true,
        maxLength: 1000
    })
];
const courseBody = f => ({
    name: val(f, 'name'),
    code: val(f, 'code'),
    description: val(f, 'description')
});

export function CoursesDesk({
    orgId,
    onExpired
}) {
    const d = useDesk(orgId, onExpired);
    const [catalog, setCatalog] = useState(null),
        [editC, setEditC] = useState(null),
        [editB, setEditB] = useState(null),
        [status, setStatus] = useState('active'),
        [enroll, setEnroll] = useState(null);
    async function load(s = status) {
        const [c, b, m, a] = await Promise.all([d.read('/courses?status=' + s), d.read('/batches?status=' + s), d.read('/members'), d.read('/courses')]);
        setCatalog({
            courses: c.courses,
            batches: b.batches,
            members: m.members,
            active: a.courses
        });
        setStatus(s);
        setEditC(null);
        setEditB(null);
        setEnroll(null);
    }
    const reload = () => load();
    const tutors = catalog?.members.filter(m => m.status === 'active' && m.roles.includes('tutor')) ?? [];
    const students = catalog?.members.filter(m => m.status === 'active' && m.roles.includes('student')) ?? [];
    const batchFields = b => [
        ...(!b ? [choice('courseId', 'Course', asOptions(catalog.active, c => `${c.name} · ${c.code}`))] : []),
        ...courseFields(b).slice(0, 2).map((f, i) => ({
            ...f,
            title: i ? 'Batch code' : 'Batch name'
        })),
        number('capacity', 'Capacity', b?.capacity ?? 30, 500),
        text('startTime', 'Start time (IST)', b?.startTime ?? '09:00', {
            type: 'time'
        }),
        text('endTime', 'End time (IST)', b?.endTime ?? '10:00', {
            type: 'time'
        }),
        choice('tutorMembershipId', 'Assigned tutor', asOptions(tutors, memberName), b?.tutorMembershipId ?? '', {
            optional: true
        })
    ];
    async function loadEnroll(b) {
        const r = await d.read('/batches/' + pathId(b._id) + '/enrollments');
        setEnroll({
            batch: b,
            rows: r.enrollments
        });
    }
    return <section className="stack">
        <div className="row">
            <p>Organize courses, class schedules and learner enrollment.</p>
            <button disabled={d.busy} onClick={() => d.run(() => load())}>
                {catalog ? 'Refresh catalogue' : 'Load course & batch catalogue'}
            </button>
        </div>
        <State {...d} />
        {catalog && <>
            <div className="row">
                <label>Catalogue status<select
                        value={status}
                        disabled={d.busy}
                        onChange={e => d.run(() => load(e.target.value))}
                    >
                        <option value="active">Active</option>
                        <option value="archived">Archived</option>
                    </select></label>
                <small>Member labels use membership IDs because the existing directory does not return names.</small>
            </div>
            {status === 'active' && <div className="desk-grid">
                <Form
                    key={editC?._id ?? 'new-course'}
                    title={editC ? 'Edit course' : 'Create course'}
                    fields={courseFields(editC)}
                    busy={d.busy}
                    submit={f => d.run(() => d.write(editC ? `/courses/${pathId(editC._id)}` : '/courses', editC ? 'PATCH' : 'POST', courseBody(f), reload))}
                >
                    {editC && <button type="button" onClick={() => setEditC(null)}>Cancel edit</button>}
                </Form>
                <Form
                    key={editB?._id ?? 'new-batch'}
                    title={editB ? 'Edit batch' : 'Create batch'}
                    fields={batchFields(editB)}
                    busy={d.busy}
                    submit={f => d.run(async () => {
                        const body = {
                            name: val(f, 'name'),
                            code: val(f, 'code'),
                            capacity: Number(f.get('capacity')),
                            startTime: val(f, 'startTime'),
                            endTime: val(f, 'endTime'),
                            days: f.getAll('days'),
                            tutorMembershipId: val(f, 'tutorMembershipId') || null
                        };
                        if (!body.days.length || body.startTime >= body.endTime) throw Error('Select teaching days and valid time order.');
                        if (!editB) body.courseId = val(f, 'courseId');
                        await d.write(editB ? `/batches/${pathId(editB._id)}` : '/batches', editB ? 'PATCH' : 'POST', body, reload);
                    })}
                >
                    <div className="day-grid">
                        {days.map(day => <label className="check" key={day}>
                            <input
                                type="checkbox"
                                name="days"
                                value={day}
                                defaultChecked={(editB?.days ?? ['mon']).includes(day)}
                            />
                            {day}
                        </label>)}
                    </div>
                    {editB && <button type="button" onClick={() => setEditB(null)}>Cancel edit</button>}
                </Form>
            </div>}
            <Rows
                title="Courses"
                rows={catalog.courses}
                render={c => <Row
                    key={c._id}
                    title={c.name}
                    meta={`${c.code} · ${c.description || 'No description'}`}
                >
                    {status === 'active' && <button disabled={d.busy} onClick={() => setEditC(c)}>Edit</button>}
                    <Confirm
                        busy={d.busy}
                        onClick={() => d.run(() => d.write(`/courses/${pathId(c._id)}/status`, 'PATCH', {
                            status: status === 'active' ? 'archived' : 'active'
                        }, reload))}
                    >
                        {status === 'active' ? 'Archive course' : 'Restore course'}
                    </Confirm>
                </Row>}
            />
            <Rows
                title="Batches"
                rows={catalog.batches}
                render={b => <Row
                    key={b._id}
                    title={b.name}
                    meta={`${b.code} · ${b.activeEnrollmentCount ?? 0}/${b.capacity} learners · ${(b.days ?? []).join(', ')} ${b.startTime ?? ''}–${b.endTime ?? ''} IST · ID ${b._id}`}
                >
                    {status === 'active' && <button disabled={d.busy} onClick={() => setEditB(b)}>Edit / assign tutor</button>}
                    <button disabled={d.busy} onClick={() => d.run(() => loadEnroll(b))}>Enrollments</button>
                    <Confirm
                        busy={d.busy}
                        onClick={() => d.run(() => d.write(`/batches/${pathId(b._id)}/status`, 'PATCH', {
                            status: status === 'active' ? 'archived' : 'active'
                        }, reload))}
                    >
                        {status === 'active' ? 'Archive batch' : 'Restore batch'}
                    </Confirm>
                </Row>}
            />
            {enroll && <>
                <Rows
                    title={`${enroll.batch.name} · enrolled learners`}
                    rows={enroll.rows}
                    render={r => <Row
                        key={r._id}
                        title={r.studentMembershipId}
                        meta={label(r.status)}
                    >
                        <Confirm
                            busy={d.busy}
                            onClick={() => d.run(() => d.write(`/batches/${pathId(enroll.batch._id)}/enrollments/${pathId(r._id)}/status`, 'PATCH', {
                                status: r.status === 'active' ? 'withdrawn' : 'active'
                            }, () => loadEnroll(enroll.batch)))}
                        >
                            {r.status === 'active' ? 'Withdraw' : 'Restore enrollment'}
                        </Confirm>
                    </Row>}
                />
                {status === 'active' && <Form
                    title="Enroll student"
                    fields={[choice('studentMembershipId', 'Active student', asOptions(students, memberName))]}
                    busy={d.busy}
                    submit={f => d.run(() => d.write(`/batches/${pathId(enroll.batch._id)}/enrollments`, 'POST', {
                        studentMembershipId: val(f, 'studentMembershipId')
                    }, () => loadEnroll(enroll.batch)))}
                />}
            </>}
        </>}
    </section>;
}

export function PeopleDesk({
    orgId,
    onExpired,
    orgType
}) {
    const d = useDesk(orgId, onExpired);
    const [data, setData] = useState(null);
    async function load() {
        const m = await d.read('/members'),
            l = await d.read('/parent-student-links'),
            i = await d.read('/invitations');
        setData({
            members: m.members,
            links: l.links,
            invites: i.invitations
        });
    }
    return <section className="stack">
        <button disabled={d.busy} onClick={() => d.run(load)}>Load people & connections</button>
        <State {...d} />
        {data && <>
            <div className="desk-grid">
                {['solo', 'institute'].includes(orgType) && <Form
                    title="Invite an account or add a workspace role"
                    fields={[
                        text('email', 'Registered email', '', {
                            type: 'email'
                        }),
                        choice('role', 'Role', [
                            ['student', 'Student'],
                            ['parent', 'Parent / guardian'],
                            ...(orgType === 'institute' ? [['tutor', 'Tutor']] : [])
                        ])
                    ]}
                    button="Send invitation"
                    busy={d.busy}
                    submit={f => d.run(() => d.write('/invitations', 'POST', {
                        email: val(f, 'email'),
                        role: val(f, 'role')
                    }, load))}
                >
                    <small>
                        {orgType === 'solo'
                            ? 'Invite students and parents to your independent teaching space. Additional tutors require an institute.'
                            : 'Existing active members may receive another compatible role.'}
                        {' '}The recipient must accept the invitation. Guardian connections require separate authorization.
                    </small>
                </Form>}
            </div>
            <Rows
                title="Membership directory"
                rows={data.members}
                render={m => <Row
                    key={m._id}
                    title={m.roles.join(' / ')}
                    meta={`${m.status} · ${m._id}`}
                >
                    {!m.roles.includes('admin') && <Confirm
                        busy={d.busy}
                        onClick={() => d.run(() => d.write(`/members/${pathId(m._id)}/status`, 'PATCH', {
                            status: m.status === 'active' ? 'suspended' : 'active'
                        }, load))}
                    >
                        {m.status === 'active' ? 'Suspend membership' : 'Restore membership'}
                    </Confirm>}
                </Row>}
            />
            <Rows
                title="Pending invitations"
                rows={data.invites}
                render={i => <Row
                    key={i._id}
                    title={i.role}
                    meta={`${i.invitedUserId} · expires ${i.expiresAt}`}
                >
                    <Confirm
                        busy={d.busy}
                        onClick={() => d.run(() => d.write(`/invitations/${pathId(i._id)}/cancel`, 'POST', {}, load))}
                    >Cancel invitation</Confirm>
                </Row>}
            />
            <Rows
                title="Guardian connections"
                rows={data.links}
                render={l => <Row
                    key={l._id}
                    title={l.relationship}
                    meta={`${l.parentMembershipId} → ${l.studentMembershipId} · ${l.status}`}
                >
                    {l.status === 'active' && <Confirm
                        busy={d.busy}
                        onClick={() => d.run(() => d.write(`/parent-student-links/${pathId(l._id)}/status`, 'PATCH', {
                            status: 'revoked'
                        }, load))}
                    >
                        Revoke link
                    </Confirm>}
                </Row>}
            />
        </>}
    </section>;
}

export function GuardianDesk({ orgId, role, onExpired }) {
    const d = useDesk(orgId, onExpired);
    const [data, setData] = useState(null);
    const path = '/guardian-requests';

    async function load(page = 1) {
        setData(await d.read(`${path}?view=${role}&page=${page}`));
    }

    function decide(request, action) {
        d.run(async () => {
            if (action === 'approve' && !window.confirm(
                'Have you independently verified the guardian relationship and authority outside TutorSphere? Approval grants access to this learner’s records.'
            )) return;
            if (action === 'confirm' && !window.confirm(
                'Do you recognize this guardian and agree to request administrator review?'
            )) return;
            await d.write(`${path}/${pathId(request._id)}/decision`, 'PATCH', {
                action,
                ...(action === 'approve' ? { relationshipVerified: true } : {})
            }, () => load(data?.page || 1));
        });
    }

    return <section className="stack">
        <article className="card">
            <h2>Guardian connection requests</h2>
            <p>Requests require student confirmation and independent administrator review before access is granted.</p>
            <button disabled={d.busy} onClick={() => d.run(() => load())}>
                Load guardian requests
            </button>
            {role === 'student' && data?.myStudentMembershipId && <>
                <label>Your student membership ID
                    <input readOnly value={data.myStudentMembershipId} />
                </label>
                <small>Share this ID privately with a verified guardian. Sharing it does not grant access.</small>
            </>}
        </article>
        <State {...d} />
        {role === 'parent' && <Form
            title="Request a guardian connection"
            fields={[
                text('studentMembershipId', 'Privately shared student membership ID', '', {
                    pattern: '[a-fA-F0-9]{24}',
                    maxLength: 24
                }),
                choice('relationship', 'Relationship', [
                    ['parent', 'Parent'], ['guardian', 'Guardian']
                ])
            ]}
            busy={d.busy}
            button="Send connection request"
            submit={f => d.run(() => d.write(path, 'POST', Object.fromEntries(f), () => load()))}
        >
            <small>Both accounts must be email-verified members of this workspace. A request alone grants no access.</small>
        </Form>}
        {data && <>
            <Rows
                title="Connection request history"
                rows={data.requests}
                render={r => <Row
                    key={r._id}
                    title={role === 'parent' ? `Student ${r.studentMembershipId}` :
                        role === 'admin' ? `${r.parentName} → ${r.studentName}` : r.parentName}
                    meta={`${label(r.relationship)} · ${label(r.status)} · expires ${new Date(r.expiresAt).toLocaleDateString('en-IN')}`}
                >
                    {role === 'student' && r.status === 'pending' && <button
                        disabled={d.busy} onClick={() => decide(r, 'confirm')}
                    >Confirm guardian</button>}
                    {role === 'student' && ['pending', 'confirmed'].includes(r.status) && <button
                        disabled={d.busy} onClick={() => decide(r, 'decline')}
                    >Decline</button>}
                    {role === 'parent' && ['pending', 'confirmed'].includes(r.status) && <button
                        disabled={d.busy} onClick={() => decide(r, 'cancel')}
                    >Cancel request</button>}
                    {role === 'admin' && r.status === 'confirmed' && <button
                        disabled={d.busy} onClick={() => decide(r, 'approve')}
                    >Approve verified relationship</button>}
                    {role === 'admin' && ['pending', 'confirmed'].includes(r.status) && <button
                        disabled={d.busy} onClick={() => decide(r, 'reject')}
                    >Reject request</button>}
                </Row>}
            />
            <Pages data={data} page={data.page} busy={d.busy} change={page => d.run(() => load(page))} />
        </>}
    </section>;
}

function BatchPicker({ d, admin, onPick }) {
    const [catalog, setCatalog] = useState(null);
    const [selected, setSelected] = useState('');

    async function load(page = 1) {
        setCatalog(null);
        setSelected('');
        onPick('');

        if (admin) {
            const active = await d.read('/batches');
            const archived = await d.read('/batches?status=archived');
            setCatalog({ batches: [...active.batches, ...archived.batches] });
        } else {
            setCatalog(await d.read(`/my-teaching-batches?page=${page}`));
        }
    }

    return (
        <article className="card stack">
            <h2>Choose teaching batch</h2>
            <button disabled={d.busy} onClick={() => d.run(() => load())}>
                {admin ? 'Load batches' : 'Load my assigned batches'}
            </button>
            {catalog && (
                <>
                    <label>
                        Batch
                        <select
                            disabled={d.busy}
                            value={selected}
                            aria-label="Batch"
                            onChange={event => {
                                setSelected(event.target.value);
                                onPick(event.target.value);
                            }}
                        >
                            <option value="">Select a batch</option>
                            {catalog.batches.map(batch => (
                                <option key={batch._id} value={batch._id}>
                                    {batch.name} · {batch.code}
                                    {batch.courseName ? ` · ${batch.courseName}` : ''}
                                    {batch.status ? ` · ${batch.status}` : ''}
                                </option>
                            ))}
                        </select>
                    </label>
                    {!catalog.batches.length && (
                        <p className="empty">No batches on this page.</p>
                    )}
                    {!admin && (
                        <Pages
                            data={catalog}
                            page={catalog.page}
                            busy={d.busy}
                            change={page => d.run(() => load(page))}
                        />
                    )}
                </>
            )}
        </article>
    );
}

function AttendanceDesk({
    orgId,
    onExpired,
    batch,
    admin
}) {
    const d = useDesk(orgId, onExpired),
        base = `/batches/${pathId(batch)}/sessions`;
    const [month, setMonth] = useState(istMonth),
        [rows, setRows] = useState(null),
        [session, setSession] = useState(null);
    async function load(m = month) {
        const r = await d.read(`${base}?month=${enc(m)}`);
        setRows(r.sessions);
        setSession(null);
    }
    async function open(id) {
        setSession((await d.read(`${base}/${pathId(id)}`)).classSession);
    }
    return <section className="stack"><State {...d} /><Form
            title="Monthly attendance sessions"
            fields={[text('month', 'Month (IST)', month, {
                type: 'month'
            })]}
            busy={d.busy}
            button="Load sessions"
            submit={f => d.run(async () => {
                const m = val(f, 'month');
                setMonth(m);
                await load(m);
            })}
        />{admin && <Form
            title="Create scheduled class session"
            fields={[text('date', 'Session date (IST)', '', {
                type: 'date'
            })]}
            busy={d.busy}
            button="Create session"
            submit={f => d.run(() => d.write(base, 'POST', {
                date: val(f, 'date')
            }, () => load()))}
        />} {rows && <Rows
            title="Class sessions"
            rows={rows}
            render={r => <Row
                key={r._id}
                title={r.date}
                meta={`${r.startTime}–${r.endTime} IST · ${r.status}`}
            >
                <button disabled={d.busy} onClick={() => d.run(() => open(r._id))}>Open attendance</button>
            </Row>}
        />} {session && <Form
            key={`${session._id}-${session.updatedAt}`}
            title={`${session.date} · ${session.status}`}
            fields={session.roster.map(r => choice(r.studentMembershipId, `Learner ${r.studentMembershipId}`, [
                ['unmarked', 'Unmarked'],
                ['present', 'Present'],
                ['absent', 'Absent'],
                ['late', 'Late'],
                ['excused', 'Excused']
            ], r.status))}
            busy={d.busy || session.status === 'finalized'}
            button="Save attendance"
            submit={f => d.run(async () => {
                const marks = session.roster.flatMap(r => {
                    const status = val(f, r.studentMembershipId);
                    if (status === 'unmarked' && r.status !== 'unmarked') throw Error('Recorded attendance cannot be cleared. Choose a recorded status.');
                    if (status === 'unmarked' || status === r.status) return [];
                    return [{
                        studentMembershipId: r.studentMembershipId,
                        status
                    }];
                });
                if (!marks.length) throw Error('Change at least one attendance status.');
                await d.write(`${base}/${pathId(session._id)}/attendance`, 'PATCH', {
                    marks
                }, () => open(session._id));
            })}
        >
            <small>Only changed rows are saved. An independent educator must mark any linked child or finalize a roster containing that child.</small>
        </Form>} {session?.status === 'open' && <Confirm
            busy={d.busy}
            onClick={() => d.run(() => d.write(`${base}/${pathId(session._id)}/finalize`, 'POST', {}, () => open(session._id)))}
        >Finalize attendance</Confirm>}</section>;
}
const assignmentFields = a => [
    text('title', 'Assignment title', a?.title, {
        minLength: 3,
        maxLength: 120
    }),
    text('instructions', 'Instructions', a?.instructions, {
        type: 'textarea',
        maxLength: 10000
    }),
    number('maxMarks', 'Maximum marks', a?.maxMarks ?? 100),
    dateTime('dueAt', 'Deadline (IST)', a?.dueAt)
];

function ReviewDesk({
    orgId,
    onExpired,
    base
}) {
    const d = useDesk(orgId, onExpired);
    const [list, setList] = useState(null),
        [detail, setDetail] = useState(null);
    async function load(p = 1) {
        setList(await d.read(`${base}/submissions?page=${p}`));
        setDetail(null);
    }
    async function open(id) {
        setDetail(null);
        setDetail(await d.read(`${base}/submissions/${pathId(id)}`));
    }
    return <section className="stack">
        <button disabled={d.busy} onClick={() => d.run(() => load())}>Load learner submissions</button>
        <State {...d} />
        {list && <>
            <Rows
                title={list.assignment.title}
                rows={list.submissions}
                render={s => <Row
                    key={s._id}
                    title={s.studentMembershipId}
                    meta={s.status}
                >
                    <button disabled={d.busy} onClick={() => d.run(() => open(s._id))}>Read submission</button>
                </Row>}
            />
            <Pages
                data={list}
                page={list.page}
                busy={d.busy}
                change={p => d.run(() => load(p))}
            />
        </>}
        {detail && <article className="card">
            <h2>Student answer</h2>
            <p className="preserve">{detail.submission.answer}</p>
            {detail.submission.status === 'evaluated' ? <p>{detail.submission.marks}/{detail.assignment.maxMarks} · {detail.submission.feedback}</p> : <Form
                key={detail.submission._id}
                title="Evaluate submission"
                fields={[
                    number('marks', 'Marks obtained', '', detail.assignment.maxMarks, 0),
                    text('feedback', 'Constructive feedback', '', {
                        type: 'textarea',
                        maxLength: 5000
                    })
                ]}
                busy={d.busy}
                submit={f => d.run(async () => {
                    if (!window.confirm('Submit final grade and feedback?')) return;
                    await d.write(`${base}/submissions/${pathId(detail.submission._id)}/grade`, 'PATCH', {
                        marks: Number(f.get('marks')),
                        feedback: val(f, 'feedback')
                    }, () => open(detail.submission._id));
                })}
            >
                <small>An independent educator must evaluate any linked child.</small>
            </Form>}
        </article>}
    </section>;
}

function AssignmentDesk({
    orgId,
    onExpired,
    batch,
    admin
}) {
    const d = useDesk(orgId, onExpired),
        base = `/batches/${pathId(batch)}/assignments`;
    const [list, setList] = useState(null),
        [detail, setDetail] = useState(null),
        [review, setReview] = useState('');
    async function load(p = 1) {
        setList(null);
        setDetail(null);
        setReview('');
        const catalogue = admin
            ? base
            : `/my-teaching-batches/${pathId(batch)}/assignments`;
        setList(await d.read(`${catalogue}?page=${p}`));
    }
    async function open(id) {
        setDetail((await d.read(`${base}/${pathId(id)}`)).assignment);
        setReview('');
    }
    return <section className="stack"><State {...d} />{admin ? <>
            <button disabled={d.busy} onClick={() => d.run(() => load())}>Load assignments</button>
            <Form
                key={detail?._id ?? 'new'}
                title={detail ? 'Edit draft assignment' : 'Create assignment'}
                fields={assignmentFields(detail)}
                busy={d.busy}
                submit={f => d.run(() => d.write(detail ? `${base}/${pathId(detail._id)}` : base, detail ? 'PATCH' : 'POST', {
                    title: val(f, 'title'),
                    instructions: val(f, 'instructions'),
                    maxMarks: Number(f.get('maxMarks')),
                    dueAt: utc(val(f, 'dueAt'))
                }, () => load()))}
            >
                {detail && <button type="button" onClick={() => setDetail(null)}>Cancel edit</button>}
            </Form>
            {list && <>
                <Rows
                    title="Assignments"
                    rows={list.assignments}
                    render={a => <Row
                        key={a._id}
                        title={a.title}
                        meta={`${a.status} · maximum ${a.maxMarks}`}
                    >
                        <small>ID {a._id}</small>
                        {a.status === 'draft' ? <>
                            <button disabled={d.busy} onClick={() => d.run(() => open(a._id))}>Edit</button>
                            <Confirm
                                busy={d.busy}
                                onClick={() => d.run(() => d.write(`${base}/${pathId(a._id)}/publish`, 'POST', {}, () => load()))}
                            >Publish assignment</Confirm>
                        </> : <button disabled={d.busy} onClick={() => setReview(a._id)}>Review submissions</button>}
                    </Row>}
                />
                <Pages
                    data={list}
                    page={list.page}
                    busy={d.busy}
                    change={p => d.run(() => load(p))}
                />
            </>}
        </> : (
            <>
                <button disabled={d.busy} onClick={() => d.run(() => load())}>
                    Load published assignments
                </button>
                {list && (
                    <>
                        <Rows
                            title="Published assignments"
                            rows={list.assignments}
                            render={assignment => (
                                <Row
                                    key={assignment._id}
                                    title={assignment.title}
                                    meta={`Maximum ${assignment.maxMarks} marks`}
                                >
                                    <button
                                        disabled={d.busy}
                                        onClick={() => setReview(assignment._id)}
                                    >
                                        Review submissions
                                    </button>
                                </Row>
                            )}
                        />
                        <Pages data={list} page={list.page} busy={d.busy}
                            change={page => d.run(() => load(page))} />
                    </>
                )}
            </>
        )} {review && <ReviewDesk
            key={review}
            orgId={orgId}
            onExpired={onExpired}
            base={`${base}/${pathId(review)}`}
        />}</section>;
}

function ExamForm({
    exam,
    busy,
    submit,
    cancel
}) {
    const [count, setCount] = useState(exam?.papers.length ?? 1);
    return <Form
        title={exam ? 'Edit draft examination' : 'Create examination'}
        fields={[text('title', 'Examination title', exam?.title, {
            minLength: 3,
            maxLength: 120
        })]}
        busy={busy}
        submit={f => submit(f, count)}
    >
        <small>All examination times are entered in IST. The server validates dates, overlap and marks.</small>
        {Array.from({
            length: count
        }, (_, i) => <div className="paper-fields" key={i}>
            <strong>Paper {i + 1}</strong>
            <Field field={text(`subject${i}`, 'Subject', exam?.papers[i]?.subject, {
                minLength: 2,
                maxLength: 100
            })} />
            <div className="two">
                <Field field={dateTime(`start${i}`, 'Starts (IST)', exam?.papers[i]?.startAt)} />
                <Field field={dateTime(`end${i}`, 'Ends (IST)', exam?.papers[i]?.endAt)} />
            </div>
            <Field field={number(`max${i}`, 'Maximum marks', exam?.papers[i]?.maxMarks ?? 100)} />
        </div>)}
        <div className="row">
            <button
                type="button"
                disabled={count >= 20}
                onClick={() => setCount(n => n + 1)}
            >Add subject</button>
            <button
                type="button"
                disabled={count <= 1}
                onClick={() => setCount(n => n - 1)}
            >Remove last subject</button>
            {cancel && <button type="button" onClick={cancel}>Cancel edit</button>}
        </div>
    </Form>;
}

function PaperDesk({
    orgId,
    onExpired,
    base
}) {
    const d = useDesk(orgId, onExpired);
    const [data, setData] = useState(null);
    const [version, setVersion] = useState(0);
    async function load() {
        setData(await d.read(base));
        setVersion(n => n + 1);
    }
    return <section className="stack">
        <button disabled={d.busy} onClick={() => d.run(load)}>Load subject marks</button>
        <State {...d} />
        {data && <Form
            key={version}
            title={`${data.paper.subject} · out of ${data.paper.maxMarks}`}
            fields={[]}
            busy={d.busy || data.examination.status !== 'scheduled'}
            submit={f => d.run(async () => {
                const marks = data.records.map((r, i) => {
                    const status = val(f, `status${i}`),
                        raw = val(f, `marks${i}`);
                    if (status === 'unmarked') {
                        if (r.status !== 'unmarked') throw Error('Recorded marks cannot be cleared.');
                        return null;
                    }
                    if (status === 'present' && (!raw || !Number.isInteger(Number(raw)) || Number(raw) < 0 || Number(raw) > data.paper.maxMarks)) throw Error('Enter whole-number marks within the maximum.');
                    const score = status === 'absent' ? null : Number(raw);
                    if (status === r.status && score === r.marks) return null;
                    return {
                        studentMembershipId: r.studentMembershipId,
                        status,
                        marks: score
                    };
                }).filter(Boolean);
                if (!marks.length) throw Error('Change at least one learner’s marks or status.');
                await d.write(base, 'PATCH', {
                    marks
                }, load);
            })}
        >
            <small>Zero is a valid score. Absent is not zero. Only changed rows are saved.</small>
            <small>Linked children require independent marking. Published results cannot be edited.</small>
            {data.records.map((r, i) => <div className="paper-fields" key={r.studentMembershipId}>
                <strong>{r.studentMembershipId}</strong>
                <div className="two">
                    <Field
                        field={choice(`status${i}`, 'Attendance', [['unmarked', 'Unmarked'], ['present', 'Present'], ['absent', 'Absent']], r.status)}
                    />
                    <Field
                        field={text(`marks${i}`, 'Marks obtained', r.marks ?? '', {
                            type: 'number',
                            min: 0,
                            max: data.paper.maxMarks,
                            step: 1,
                            optional: true
                        })}
                    />
                </div>
            </div>)}
        </Form>}
    </section>;
}

function ExamDesk({
    orgId,
    onExpired,
    batch,
    admin
}) {
    const d = useDesk(orgId, onExpired),
        base = `/batches/${pathId(batch)}/examinations`;
    const [list, setList] = useState(null),
        [detail, setDetail] = useState(null),
        [paper, setPaper] = useState('');
    async function load(p = 1) {
        setList(null);
        setDetail(null);
        setPaper('');
        const catalogue = admin
            ? base
            : `/my-teaching-batches/${pathId(batch)}/examinations`;
        setList(await d.read(`${catalogue}?page=${p}`));
    }
    async function open(id) {
        setDetail((await d.read(`${base}/${pathId(id)}`)).examination);
        setPaper('');
    }
    return <section className="stack"><State {...d} />{admin ? <><button disabled={d.busy} onClick={() => d.run(() => load())}>Load examinations</button>{(!detail || detail.status === 'draft') && <ExamForm
                key={detail?._id ?? 'new'}
                exam={detail}
                busy={d.busy}
                cancel={detail ? () => setDetail(null) : null}
                submit={(f, count) => d.run(() => d.write(detail ? `${base}/${pathId(detail._id)}` : base, detail ? 'PATCH' : 'POST', {
                    title: val(f, 'title'),
                    papers: Array.from({
                        length: count
                    }, (_, i) => ({
                        subject: val(f, `subject${i}`),
                        startAt: utc(val(f, `start${i}`)),
                        endAt: utc(val(f, `end${i}`)),
                        maxMarks: Number(f.get(`max${i}`))
                    }))
                }, () => load()))}
            />} {list && <>
                <Rows
                    title="Examination register"
                    rows={list.examinations}
                    render={e => <Row
                        key={e._id}
                        title={e.title}
                        meta={`${label(e.status)} · ${e._id}`}
                    >
                        <button disabled={d.busy} onClick={() => d.run(() => open(e._id))}>Open examination</button>
                    </Row>}
                />
                <Pages
                    data={list}
                    page={list.page}
                    busy={d.busy}
                    change={p => d.run(() => load(p))}
                />
            </>}{detail && <article className="card">
                <h2>{detail.title}</h2>
                <p>
                    {label(detail.status)}
                </p>
                {detail.papers.map(p => <Row
                    key={p._id}
                    title={p.subject}
                    meta={`Maximum ${p.maxMarks} · paper ID ${p._id}`}
                >
                    {detail.status !== 'draft' && <button
                        disabled={d.busy}
                        onClick={() => setPaper(`${base}/${pathId(detail._id)}/papers/${pathId(p._id)}/marks`)}
                    >Subject marks</button>}
                </Row>)}
                {detail.status === 'draft' && <Confirm
                    busy={d.busy}
                    onClick={() => d.run(() => d.write(`${base}/${pathId(detail._id)}/schedule`, 'POST', {}, () => open(detail._id)))}
                >Schedule examination</Confirm>}
                {detail.status === 'scheduled' && <Confirm
                    busy={d.busy}
                    onClick={() => d.run(() => d.write(`${base}/${pathId(detail._id)}/publish-results`, 'POST', {}, () => open(detail._id)))}
                >Publish final results</Confirm>}
            </article>}</> : (
            <>
                <button disabled={d.busy} onClick={() => d.run(() => load())}>
                    Load assigned examinations
                </button>
                {list && (
                    <>
                        <Rows
                            title="Assigned examinations"
                            rows={list.examinations}
                            render={exam => (
                                <Row key={exam._id} title={exam.title} meta={label(exam.status)}>
                                    <button disabled={d.busy} onClick={() => {
                                        setDetail(exam);
                                        setPaper('');
                                    }}>Open examination</button>
                                </Row>
                            )}
                        />
                        <Pages data={list} page={list.page} busy={d.busy}
                            change={page => d.run(() => load(page))} />
                    </>
                )}
                {detail && (
                    <article className="card">
                        <h2>{detail.title}</h2>
                        {detail.papers.map(subject => (
                            <Row key={subject._id} title={subject.subject}
                                meta={`Maximum ${subject.maxMarks} marks`}>
                                <button disabled={d.busy} onClick={() => setPaper(
                                    `${base}/${pathId(detail._id)}/papers/${pathId(subject._id)}/marks`
                                )}>Subject marks</button>
                            </Row>
                        ))}
                    </article>
                )}
            </>
        )} {paper && <PaperDesk
            key={paper}
            orgId={orgId}
            onExpired={onExpired}
            base={paper}
        />}</section>;
}

export function TeachingDesk({
    orgId,
    onExpired,
    role,
    screen
}) {
    const d = useDesk(orgId, onExpired),
        [batch, setBatch] = useState('');
    const admin = role === 'admin',
        props = {
            orgId,
            onExpired,
            batch,
            admin
        };
    return <section className="stack">
        <State {...d} />
        <BatchPicker
            d={d}
            admin={admin}
            onPick={setBatch}
        />
        {batch && <div key={batch + screen}>
            {screen === 'attendance-admin' ? <AttendanceDesk {...props} /> : screen === 'assignments-admin' ? <AssignmentDesk {...props} /> : screen === 'exams-admin' ? <ExamDesk {...props} /> : <FeesDesk {...props} />}
        </div>}
    </section>;
}

function ComponentFields({
    existing = [],
    max = 20,
    dateOnly = false
}) {
    const [count, setCount] = useState(existing.length || 1);
    return <>
        <small>
            {dateOnly ? 'Installments must be ordered by due date.' : 'Enter amounts in rupees; they are converted to integer paise.'}
        </small>
        {Array.from({
            length: count
        }, (_, i) => <div className="two paper-fields" key={i}>
            <Field
                field={dateOnly
                    ? text(`part${i}`, 'Due date', existing[i]?.dueDate, {
                        type: 'date'
                    })
                    : text(`part${i}`, 'Component name', existing[i]?.name, {
                        minLength: 2,
                        maxLength: 100
                    })}
            />
            <Field
                field={text(`amount${i}`, 'Amount (₹)', existing[i] ? String(existing[i].amountPaise / 100) : '', {
                    inputMode: 'decimal',
                    pattern: '[0-9]+(\\.[0-9]{1,2})?'
                })}
            />
        </div>)}
        <input
            type="hidden"
            name="partCount"
            value={count}
        />
        <div className="row">
            <button
                type="button"
                disabled={count >= max}
                onClick={() => setCount(n => n + 1)}
            >Add {dateOnly ? 'installment' : 'component'}</button>
            <button
                type="button"
                disabled={count <= 1}
                onClick={() => setCount(n => n - 1)}
            >Remove last</button>
        </div>
    </>;
}

function InvoiceDetail({
    orgId,
    onExpired,
    base,
    admin
}) {
    const d = useDesk(orgId, onExpired);
    const [data, setData] = useState(null),
        [receipt, setReceipt] = useState(null),
        [terms, setTerms] = useState(false),
        [install, setInstall] = useState(false);
    const pendingKey = `tutorsphere:pending-payment:${orgId}:${base}`;
    async function load(p = 1) {
        if (admin) {
            const i = await d.read(base),
                s = await d.read(`${base}/payment-schedule`),
                h = await d.read(`${base}/payments?page=${p}`);
            setData({
                invoice: i.invoice,
                schedule: s.schedule,
                payments: h.payments,
                page: h.page,
                hasMore: h.hasMore
            });
            const saved = JSON.parse(sessionStorage.getItem(pendingKey) || 'null');
            if (saved && h.payments.some(p => p.requestId === saved.requestId)) sessionStorage.removeItem(pendingKey);
        } else {
            const r = await d.read(`${base}?page=${p}`);
            setData({
                ...r,
                schedule: r.invoice
            });
        }
        setReceipt(null);
    }
    const v = data?.invoice;
    return <section className="stack">
        <button disabled={d.busy} onClick={() => d.run(() => load())}>Load invoice & receipts</button>
        <State {...d} />
        {v && <>
            <article className="card">
                <h2>{v.feeName}</h2>
                <p>{fmt(v.payableAmountPaise)} payable · {fmt(v.amountPaidPaise)} paid · {fmt(v.balancePaise)} outstanding</p>
                <p>
                    {label(v.status)}
                </p>
                {data.schedule.installments.map((r, i) => <Row
                    key={i}
                    title={`Due ${r.dueDate}`}
                    meta={`${fmt(r.paidAmountPaise)} / ${fmt(r.amountPaise)} · ${label(r.status)}${r.overdue ? ' · overdue' : ''}`}
                />)}
            </article>
            {admin && v.amountPaidPaise === 0 && !v.terms && <>
                <button disabled={d.busy} onClick={() => setTerms(x => !x)}>
                    {terms ? 'Close terms' : 'Configure discount / installments'}
                </button>
                {terms && <Form
                    title="Configure invoice terms once"
                    fields={[
                        text('discount', 'Discount (₹)', '0', {
                            inputMode: 'decimal'
                        }),
                        text('discountReason', 'Discount reason', '', {
                            optional: true,
                            maxLength: 500
                        })
                    ]}
                    busy={d.busy}
                    submit={f => d.run(async () => {
                        const discountAmountPaise = paise(val(f, 'discount'));
                        const body = {
                            discountAmountPaise,
                            installments: install ? Array.from({
                                length: Number(f.get('partCount'))
                            }, (_, i) => ({
                                dueDate: val(f, `part${i}`),
                                amountPaise: paise(val(f, `amount${i}`))
                            })) : []
                        };
                        if (discountAmountPaise) body.discountReason = val(f, 'discountReason');
                        if (!window.confirm('Terms cannot be changed after configuration. Continue?')) return;
                        await d.write(`${base}/terms`, 'PATCH', body, () => load());
                        setTerms(false);
                    })}
                >
                    <label className="check"><input
                            type="checkbox"
                            checked={install}
                            onChange={e => setInstall(e.target.checked)}
                        /> Add installments</label>
                    {install && <ComponentFields
                        existing={[{
                            dueDate: '',
                            amountPaise: 0
                        }, {
                            dueDate: '',
                            amountPaise: 0
                        }]}
                        max={12}
                        dateOnly
                    />}
                </Form>}
            </>}
            {admin && v.balancePaise > 0 && <Form
                title="Record a received payment"
                fields={[
                    text('amount', 'Amount received (₹)', '', {
                        inputMode: 'decimal'
                    }),
                    choice('method', 'Payment method', [['cash', 'Cash'], ['upi', 'UPI'], ['bank_transfer', 'Bank transfer']]),
                    text('reference', 'External reference (required except cash)', '', {
                        optional: true,
                        maxLength: 80
                    })
                ]}
                button="Record payment"
                busy={d.busy}
                submit={(f, form) => d.run(async () => {
                    const amountPaise = paise(val(f, 'amount')),
                        method = val(f, 'method'),
                        reference = val(f, 'reference').toUpperCase();
                    if (amountPaise < 1 || amountPaise > v.balancePaise) throw Error('Amount must be within the outstanding balance.');
                    if (method === 'cash' && reference || method !== 'cash' && !reference) throw Error('Reference is required for non-cash only.');
                    const fields = {
                        amountPaise,
                        method,
                        ...(reference ? {
                            reference
                        } : {})
                    };
                    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(fields))))).map(n => n.toString(16).padStart(2, '0')).join('');
                    const pending = JSON.parse(sessionStorage.getItem(pendingKey) || 'null');
                    if (pending && pending.hash !== hash) throw Error('A previous payment attempt is unresolved. Reload and reconcile the ledger, or retry the exact same payment details.');
                    if (!window.confirm('Confirm this payment was actually received?')) return;
                    const requestId = pending?.requestId ?? crypto.randomUUID();
                    sessionStorage.setItem(pendingKey, JSON.stringify({
                        hash,
                        requestId
                    }));
                    try {
                        await d.write(`${base}/payments`, 'POST', {
                            ...fields,
                            requestId
                        }, () => load());
                        sessionStorage.removeItem(pendingKey);
                        form.reset();
                    } catch (e) {
                        if (!pending && [400, 403, 404, 409].includes(e.status)) sessionStorage.removeItem(pendingKey);
                        throw e;
                    }
                })}
            >
                <small>Records a payment received elsewhere; this is not a payment gateway. Uncertain attempts retain their request ID in this browser tab. Reconcile the ledger before repeating a payment from another tab or device.</small>
            </Form>}
            <Rows
                title="Payment receipts"
                rows={data.payments}
                render={p => <Row
                    key={p._id ?? p.paymentId}
                    title={`${label(p.method)} · ${fmt(p.amountPaise)}`}
                    meta={p.recordedAt}
                >
                    <button
                        disabled={d.busy}
                        onClick={() => d.run(async () => {
                            setReceipt((await d.read(`${base}/payments/${pathId(p._id ?? p.paymentId)}/receipt`)).receipt);
                        })}
                    >View receipt</button>
                </Row>}
            />
            <Pages
                data={data}
                page={data.page}
                busy={d.busy}
                change={p => d.run(() => load(p))}
            />
            {receipt && <article className="card receipt">
                <h2>Payment receipt</h2>
                <p>{receipt.receiptNumber}</p>
                <p>{receipt.feeName} · {fmt(receipt.amountPaise)} · {label(receipt.method)}</p>
                <small>Recorded {receipt.recordedAt}</small>
                <button onClick={() => window.print()}>Print page / save as PDF</button>
            </article>}
        </>}
    </section>;
}

function FeesDesk({
    orgId,
    onExpired,
    batch
}) {
    const d = useDesk(orgId, onExpired),
        base = `/batches/${pathId(batch)}`;
    const [templates, setTemplates] = useState(null),
        [invoices, setInvoices] = useState(null),
        [students, setStudents] = useState([]),
        [edit, setEdit] = useState(null),
        [invoice, setInvoice] = useState('');
    async function load(p = 1) {
        const r = await d.read(`${base}/fee-structures?page=${p}`);
        setTemplates(r);
        setEdit(null);
    }
    async function loadInvoices(p = 1) {
        setInvoices(await d.read(`${base}/invoices?page=${p}`));
        setInvoice('');
    }
    async function setup() {
        await load();
        await loadInvoices();
        setStudents((await d.read(`${base}/enrollments`)).enrollments.filter(e => e.status === 'active'));
    }
    return <section className="stack">
        <button disabled={d.busy} onClick={() => d.run(setup)}>Load fee structures and invoices</button>
        <State {...d} />
        {templates && <>
            <Form
                key={edit?._id ?? 'new'}
                title={edit ? 'Edit fee structure' : 'Create fee structure'}
                fields={[
                    text('name', 'Fee name', edit?.name, {
                        minLength: 3,
                        maxLength: 120
                    }),
                    text('code', 'Fee code', edit?.code, {
                        pattern: '[A-Za-z0-9][A-Za-z0-9_\\-]{1,19}'
                    }),
                    choice('frequency', 'Billing frequency', [['monthly', 'Monthly'], ['one_time', 'One time']], edit?.frequency ?? 'monthly')
                ]}
                busy={d.busy}
                submit={f => d.run(() => d.write(edit ? `${base}/fee-structures/${pathId(edit._id)}` : `${base}/fee-structures`, edit ? 'PATCH' : 'POST', {
                    name: val(f, 'name'),
                    code: val(f, 'code'),
                    frequency: val(f, 'frequency'),
                    components: Array.from({
                        length: Number(f.get('partCount'))
                    }, (_, i) => ({
                        name: val(f, `part${i}`),
                        amountPaise: paise(val(f, `amount${i}`))
                    }))
                }, () => load()))}
            >
                <ComponentFields existing={edit?.components} />
                {edit && <button type="button" onClick={() => setEdit(null)}>Cancel edit</button>}
            </Form>
            <Rows
                title="Fee structures"
                rows={templates.feeStructures}
                render={t => <Row
                    key={t._id}
                    title={t.name}
                    meta={`${t.frequency} · ${t.status}`}
                >
                    {t.status === 'draft' && <button
                        disabled={d.busy}
                        onClick={() => d.run(async () => setEdit((await d.read(`${base}/fee-structures/${pathId(t._id)}`)).feeStructure))}
                    >Edit</button>}
                    {t.status !== 'archived' && <Confirm
                        busy={d.busy}
                        onClick={() => d.run(() => d.write(`${base}/fee-structures/${pathId(t._id)}/status`, 'PATCH', {
                            status: t.status === 'draft' ? 'active' : 'archived'
                        }, () => load()))}
                    >
                        {t.status === 'draft' ? 'Activate template' : 'Archive template'}
                    </Confirm>}
                </Row>}
            />
            <Pages
                data={templates}
                page={templates.page}
                busy={d.busy}
                change={p => d.run(() => load(p))}
            />
            <Form
                title="Issue invoice"
                fields={[
                    choice('feeStructureId', 'Active template (current page)', asOptions(templates.feeStructures.filter(t => t.status === 'active'), t => `${t.name} · ${t.frequency}`)),
                    choice('studentMembershipId', 'Enrolled student', students.map(e => [e.studentMembershipId, e.studentMembershipId])),
                    text('billingPeriod', 'Billing month (monthly only)', '', {
                        type: 'month',
                        optional: true
                    }),
                    text('dueDate', 'Due date', '', {
                        type: 'date'
                    })
                ]}
                busy={d.busy}
                submit={f => d.run(async () => {
                    const body = {
                        feeStructureId: val(f, 'feeStructureId'),
                        studentMembershipId: val(f, 'studentMembershipId'),
                        dueDate: val(f, 'dueDate')
                    };
                    const t = templates.feeStructures.find(t => t._id === body.feeStructureId);
                    if (t.frequency === 'monthly') {
                        if (!val(f, 'billingPeriod')) throw Error('Select the billing month.');
                        body.billingPeriod = val(f, 'billingPeriod');
                    }
                    await d.write(`${base}/invoices`, 'POST', body, () => loadInvoices());
                })}
            />
        </>}
        {invoices && <>
            <Rows
                title="Invoice register"
                rows={invoices.invoices}
                render={v => <Row
                    key={v._id}
                    title={v.feeName}
                    meta={`${v.studentMembershipId} · ${label(v.status)} · ${fmt(v.balancePaise)} outstanding`}
                >
                    <button disabled={d.busy} onClick={() => setInvoice(v._id)}>Open invoice</button>
                </Row>}
            />
            <Pages
                data={invoices}
                page={invoices.page}
                busy={d.busy}
                change={p => d.run(() => loadInvoices(p))}
            />
        </>}
        {invoice && <InvoiceDetail
            key={invoice}
            orgId={orgId}
            onExpired={onExpired}
            base={`${base}/invoices/${pathId(invoice)}`}
            admin
        />}
    </section>;
}

export function LearnerDesk({
    orgId,
    onExpired,
    role,
    child,
    screen
}) {
    const d = useDesk(orgId, onExpired),
        prefix = role === 'parent' ? `/my-children/${pathId(child)}/` : '/my-';
    const [data, setData] = useState(null),
        [detail, setDetail] = useState(null),
        [month, setMonth] = useState(istMonth);
    const base = prefix + screen;
    async function load(p = 1, m = month) {
        setDetail(null);
        setData(await d.read(`${base}?${screen === 'assignments' ? `page=${p}` : `month=${enc(m)}${screen === 'academic-progress' ? `&page=${p}` : ''}`}`));
    }
    async function open(id) {
        setDetail(null);
        setDetail(await d.read(`${base}/${pathId(id)}`));
    }
    if (role === 'parent' && !child) return null;
    return <section className="stack">
        <State {...d} />
        {screen === 'assignments' ? <button disabled={d.busy} onClick={() => d.run(() => load())}>Load my assignments</button> : <Form
            title={screen === 'attendance' ? 'Attendance history' : 'Academic progress'}
            fields={[text('month', 'Month (IST)', month, {
                type: 'month'
            })]}
            busy={d.busy}
            button="View report"
            submit={f => d.run(async () => {
                const m = val(f, 'month');
                setMonth(m);
                await load(1, m);
            })}
        />}
        {data && screen === 'assignments' && <>
            <Rows
                title="My assignments"
                rows={data.assignments}
                render={a => <Row
                    key={a._id}
                    title={a.title}
                    meta={`${label(a.submissionStatus)} · max ${a.maxMarks} · deadline ${a.dueAt}`}
                >
                    <button disabled={d.busy} onClick={() => d.run(() => open(a._id))}>Open assignment</button>
                </Row>}
            />
            <Pages
                data={data}
                page={data.page}
                busy={d.busy}
                change={p => d.run(() => load(p))}
            />
        </>}
        {detail && <article className="card">
            <h2>{detail.assignment.title}</h2>
            <p className="preserve">{detail.assignment.instructions}</p>
            {detail.submission ? <>
                <p>
                    {label(detail.submission.status)}
                </p>
                <p className="preserve">{detail.submission.answer}</p>
                {detail.submission.status === 'evaluated' && <>
                    <h2>{detail.submission.marks} / {detail.assignment.maxMarks}</h2>
                    <p>{detail.submission.feedback}</p>
                </>}
            </> : <Form
                title="Your answer"
                fields={[text('answer', 'Answer', '', {
                    type: 'textarea',
                    maxLength: 10000
                })]}
                busy={d.busy}
                button="Submit answer"
                submit={f => d.run(async () => {
                    if (!window.confirm('Submit final answer? You cannot edit it after submission.')) return;
                    await d.write(`${base}/${pathId(detail.assignment._id)}/submission`, 'POST', {
                        answer: val(f, 'answer')
                    }, () => open(detail.assignment._id));
                })}
            />}
        </article>}
        {data?.report && <>
            <div className="metrics">
                {Object.entries(data.report.summary).map(([k, v]) => <article className="card metric" key={k}>
                    <small>
                        {k.replace(/([A-Z])/g, ' $1').replace(/^./, x => x.toUpperCase())}
                    </small>
                    <strong>
                        {v === null ? '—' : v}
                        {k.toLowerCase().includes('percentage') && v !== null ? '%' : ''}
                    </strong>
                </article>)}
            </div>
            <Rows
                title="Learning records"
                rows={data.report.records}
                render={r => <Row
                    key={r.assignmentId ?? r.sessionId}
                    title={r.title ?? `${r.date} · ${r.startTime}–${r.endTime}`}
                    meta={`${label(r.submissionStatus ?? r.status)}${r.maxMarks !== undefined ? ` · ${r.marks ?? '—'} / ${r.maxMarks}` : ''}`}
                >
                    {r.feedback && <p className="preserve">{r.feedback}</p>}
                </Row>}
            />
            <Pages
                data={data.report}
                page={data.report.page}
                busy={d.busy}
                change={p => d.run(() => load(p))}
            />
        </>}
    </section>;
}

export function LearnerInvoices({
    orgId,
    onExpired,
    role,
    child,
    report
}) {
    const [invoice, setInvoice] = useState('');
    const base = role === 'parent' ? `/my-children/${pathId(child)}/finances` : '/my-finances';
    return <section className="stack">
        <Rows
            title="Invoice details & receipts"
            rows={report.invoices}
            render={v => <Row
                key={v.invoiceId}
                title={v.feeName}
                meta={v.billingPeriod ?? 'One-time fee'}
            >
                <button onClick={() => setInvoice(v.invoiceId)}>Open invoice</button>
            </Row>}
        />
        {invoice && <InvoiceDetail
            key={invoice}
            orgId={orgId}
            onExpired={onExpired}
            base={`${base}/invoices/${pathId(invoice)}`}
            admin={false}
        />}
    </section>;
}

// The overview is read-only and reuses the same tenant-scoped APIs as the desks.
function OverviewMetric({ title, value, note }) {
    return (
        <article className="card metric">
            <small>{title}</small>
            <strong>{value ?? '—'}</strong>
            {note && <small>{note}</small>}
        </article>
    );
}

function OverviewBar({ title, percent, note }) {
    const available = Number.isFinite(percent) && percent >= 0 && percent <= 100;
    return (
        <div className="subject">
            <div className="row">
                <strong>{title}</strong>
                <strong>{available ? `${percent}%` : 'Not available'}</strong>
            </div>
            {available && <progress max={100} value={percent} aria-label={title} />}
            <small>{note}</small>
        </div>
    );
}

function overviewDate(value) {
    return new Intl.DateTimeFormat('en-IN', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Asia/Kolkata'
    }).format(new Date(value));
}

function ExamPreview({ exams, loadedAt, busy, onOpen }) {
    const scheduled = exams.examinations.filter(exam => exam.status === 'scheduled');
    const papers = scheduled.flatMap(exam => (exam.papers ?? [])
        .filter(paper => new Date(paper.startAt).getTime() >= loadedAt)
        .map(paper => ({ ...paper, examId: exam._id, examTitle: exam.title }))
    ).sort((a, b) => new Date(a.startAt) - new Date(b.startAt));
    // Admin catalogue deliberately omits paper details; do not invent timings.
    const titles = scheduled.filter(exam => !Array.isArray(exam.papers));
    return (
        <article className="card stack">
            <h2>Examination outlook</h2>
            <small>Upcoming papers from the loaded catalogue, as of refresh (IST).</small>
            {papers.slice(0, 6).map(paper => (
                <Row
                    key={`${paper.examId}:${paper._id}`}
                    title={`${paper.subject} · ${paper.examTitle}`}
                    meta={`${overviewDate(paper.startAt)} · max ${paper.maxMarks}`}
                />
            ))}
            {titles.slice(0, 6).map(exam => (
                <Row key={exam._id} title={exam.title} meta="Scheduled · open examination for paper timings" />
            ))}
            {!papers.length && !titles.length && (
                <p className="empty">No upcoming papers in the loaded records.</p>
            )}
            {(exams.hasMore || papers.length > 6 || titles.length > 6) && (
                <small>Preview only. More records may be available in the examination desk.</small>
            )}
            <button disabled={busy} onClick={onOpen}>Open examinations</button>
        </article>
    );
}

function LearnerOverview({ d, role, child, busy, navigate }) {
    const [month, setMonth] = useState(istMonth);
    const [snapshot, setSnapshot] = useState(null);
    const disabled = busy || d.busy;
    async function load() {
        setSnapshot(null);
        const prefix = role === 'parent' ? `/my-children/${enc(child)}/` : '/my-';
        const attendance = await d.read(`${prefix}attendance?month=${enc(month)}`);
        const progress = await d.read(`${prefix}academic-progress?month=${enc(month)}&page=1`);
        const exams = await d.read(`${prefix}examinations?status=scheduled&page=1`);
        setSnapshot({ attendance: attendance.report, progress: progress.report, exams, loadedAt: Date.now() });
    }
    if (role === 'parent' && !child) {
        return <p className="empty">Select an authorized linked child above to view their academic overview.</p>;
    }
    const a = snapshot?.attendance.summary;
    const s = snapshot?.progress.summary;
    const pending = (snapshot?.progress.records ?? [])
        .filter(record => record.submissionStatus === 'not_submitted')
        .sort((left, right) => new Date(left.dueAt) - new Date(right.dueAt));
    return (
        <section className="stack">
            <article className="card stack">
                <h2>Monthly learning overview</h2>
                <label>
                    Report month (IST)
                    <input
                        type="month"
                        value={month}
                        disabled={disabled}
                        onChange={event => {
                            setMonth(event.target.value);
                            setSnapshot(null);
                        }}
                    />
                </label>
                <button className="primary" disabled={disabled || !month} onClick={() => d.run(load)}>
                    {snapshot ? 'Refresh academic snapshot' : 'Load academic snapshot'}
                </button>
                <small>Attendance uses finalized sessions; assignment totals use deadlines within the selected month. Examinations are a separate upcoming preview.</small>
            </article>
            {snapshot && (
                <>
                    <small>Loaded {overviewDate(snapshot.loadedAt)} IST · {month} reports</small>
                    <div className="metrics">
                        <OverviewMetric title="Attendance" value={a.attendancePercentage == null ? null : `${a.attendancePercentage}%`} note={`${a.totalSessions} finalized sessions`} />
                        <OverviewMetric title="Assignments completed" value={`${s.completed} / ${s.totalAssignments}`} note="Submitted or evaluated" />
                        <OverviewMetric title="Evaluated marks" value={s.evaluatedMaxMarks > 0 ? `${s.marksObtained} / ${s.evaluatedMaxMarks}` : null} note="Evaluated assignments only" />
                        <OverviewMetric title="Overdue assignments" value={s.overdue} note="Outstanding this report month" />
                    </div>
                    <div className="desk-grid">
                        <article className="card stack">
                            <h2>Attendance breakdown</h2>
                            {['present', 'late', 'absent', 'excused'].map(status => (
                                <OverviewBar
                                    key={status}
                                    title={status[0].toUpperCase() + status.slice(1)}
                                    percent={a.totalSessions > 0 ? Math.round(a[status] * 100 / a.totalSessions) : null}
                                    note={`${a[status]} of ${a.totalSessions} finalized sessions`}
                                />
                            ))}
                            <small>Attendance rate includes present and late; excused sessions are excluded from the rate denominator.</small>
                            <button disabled={disabled} onClick={() => navigate('attendance')}>Open attendance</button>
                        </article>
                        <article className="card stack">
                            <h2>Learning indicators</h2>
                            <OverviewBar title="Assignment completion" percent={s.completionPercentage} note={`${s.completed} of ${s.totalAssignments} assignments completed`} />
                            <OverviewBar title="Evaluated performance" percent={s.performancePercentage} note={`${s.evaluated} evaluated assignments`} />
                            <p>{s.overdue > 0 ? 'Prioritize outstanding work and discuss any difficulties with your tutor.' : s.totalAssignments > 0 ? 'Review your next deadlines and use feedback to guide your learning.' : 'No assignments in this report month. Select another month or ask your tutor about upcoming learning tasks.'}</p>
                            <button disabled={disabled} onClick={() => navigate('academic-progress')}>Open learning progress</button>
                        </article>
                        <article className="card stack">
                            <h2>Outstanding assignment deadlines</h2>
                            <small>Selected month · first report page · up to six records.</small>
                            {pending.slice(0, 6).map(record => (
                                <Row key={record.assignmentId} title={record.title} meta={`${overviewDate(record.dueAt)} IST · ${record.overdue ? 'Overdue' : 'Not submitted'}`} />
                            ))}
                            {!pending.length && <p className="empty">No outstanding assignments on this page.</p>}
                            {(snapshot.progress.hasMore || pending.length > 6) && <small>More records may be available in Learning progress.</small>}
                            <button disabled={disabled} onClick={() => navigate(role === 'student' ? 'assignments' : 'academic-progress')}>
                                {role === 'student' ? 'Open my assignments' : 'Open learning progress'}
                            </button>
                        </article>
                        <ExamPreview exams={snapshot.exams} loadedAt={snapshot.loadedAt} busy={disabled} onOpen={() => navigate('examinations')} />
                    </div>
                </>
            )}
        </section>
    );
}

function StaffOverview({ d, role, busy, navigate }) {
    const [catalog, setCatalog] = useState(null);
    const [batch, setBatch] = useState('');
    const [month, setMonth] = useState(istMonth);
    const [detail, setDetail] = useState(null);
    const disabled = busy || d.busy;
    const admin = role === 'admin';
    async function load(page = 1) {
        setCatalog(null);
        setBatch('');
        setDetail(null);
        if (admin) {
            const courses = await d.read('/courses');
            const batches = await d.read('/batches');
            const members = await d.read('/members');
            setCatalog({ ...batches, courses: courses.courses, members: members.members });
        } else {
            setCatalog(await d.read(`/my-teaching-batches?page=${page}`));
        }
    }
    async function loadDetail() {
        setDetail(null);
        const base = `/batches/${enc(batch)}`;
        const teaching = `/my-teaching-batches/${enc(batch)}`;
        const sessions = await d.read(`${base}/sessions?month=${enc(month)}`);
        const assignments = await d.read(admin ? `${base}/assignments?status=published&page=1` : `${teaching}/assignments?page=1`);
        const exams = await d.read(admin ? `${base}/examinations?status=scheduled&page=1` : `${teaching}/examinations?page=1`);
        setDetail({ sessions: sessions.sessions, assignments, exams, loadedAt: Date.now() });
    }
    const selected = catalog?.batches.find(row => row._id === batch);
    const futureSessions = (detail?.sessions ?? []).filter(session => (
        new Date(`${session.date}T${session.startTime}:00+05:30`).getTime() >= detail.loadedAt
    )).sort((left, right) => `${left.date}T${left.startTime}`.localeCompare(`${right.date}T${right.startTime}`));
    const deadlines = (detail?.assignments.assignments ?? []).filter(assignment => (
        assignment.status === 'published' && new Date(assignment.dueAt).getTime() >= detail.loadedAt
    )).sort((left, right) => new Date(left.dueAt) - new Date(right.dueAt));
    return (
        <section className="stack">
            <article className="card stack">
                <h2>{admin ? 'Workspace academic overview' : 'My teaching overview'}</h2>
                <button className="primary" disabled={disabled} onClick={() => d.run(() => load())}>
                    {catalog ? 'Refresh academic snapshot' : 'Load academic snapshot'}
                </button>
                <small>{admin ? 'Counts reflect active catalogue and membership records returned by the workspace APIs.' : 'Only your assigned active batches are included. Use pagination to review additional batches.'}</small>
            </article>
            {catalog && (
                <>
                    <div className="metrics">
                        {admin && <OverviewMetric title="Active courses" value={catalog.courses.length} />}
                        <OverviewMetric title={admin ? 'Active batches' : 'Assigned batches on page'} value={catalog.batches.length} />
                        {admin ? (
                            <>
                                <OverviewMetric title="Active learner memberships" value={catalog.members.filter(member => member.status === 'active' && member.roles.includes('student')).length} />
                                <OverviewMetric title="Active tutor memberships" value={catalog.members.filter(member => member.status === 'active' && member.roles.includes('tutor')).length} />
                            </>
                        ) : <OverviewMetric title="Enrolled seats on page" value={catalog.batches.reduce((total, row) => total + (row.activeEnrollmentCount ?? 0), 0)} note="Not a count of unique learners" />}
                    </div>
                    <article className="card stack">
                        <h2>Explore a teaching batch</h2>
                        <label>
                            Batch
                            <select aria-label="Batch" value={batch} disabled={disabled} onChange={event => {
                                setBatch(event.target.value);
                                setDetail(null);
                            }}>
                                <option value="">Select a batch</option>
                                {catalog.batches.map(row => <option key={row._id} value={row._id}>{row.name} · {row.code}</option>)}
                            </select>
                        </label>
                        {!catalog.batches.length && <p className="empty">No active batches on this page.</p>}
                        {!admin && <Pages data={catalog} page={catalog.page} busy={disabled} change={page => d.run(() => load(page))} />}
                        {selected && (
                            <>
                                <p>{selected.courseName ? `${selected.courseName} · ` : ''}{(selected.days ?? []).join(', ')} · {selected.startTime}–{selected.endTime} IST</p>
                                <small>Recurring timetable, not a guarantee that a session has been created.</small>
                                <OverviewBar title="Batch capacity used" percent={selected.capacity > 0 ? Math.round((selected.activeEnrollmentCount ?? 0) * 100 / selected.capacity) : null} note={`${selected.activeEnrollmentCount ?? 0} of ${selected.capacity} seats enrolled`} />
                                <label>
                                    Class session month (IST)
                                    <input type="month" value={month} disabled={disabled} onChange={event => {
                                        setMonth(event.target.value);
                                        setDetail(null);
                                    }} />
                                </label>
                                <button disabled={disabled || !month} onClick={() => d.run(loadDetail)}>Load batch activity</button>
                            </>
                        )}
                    </article>
                </>
            )}
            {detail && (
                <>
                    <small>Loaded {overviewDate(detail.loadedAt)} IST · selected batch only</small>
                    <div className="metrics">
                        <OverviewMetric title="Class sessions this month" value={detail.sessions.length} />
                        <OverviewMetric title="Open attendance sessions" value={detail.sessions.filter(session => session.status === 'open').length} />
                        <OverviewMetric title="Finalized sessions" value={detail.sessions.filter(session => session.status === 'finalized').length} />
                    </div>
                    <div className="desk-grid">
                        <article className="card stack">
                            <h2>Upcoming created class sessions</h2>
                            <small>{month} · only actual session records, not recurring timetable estimates.</small>
                            {futureSessions.slice(0, 6).map(session => (
                                <Row key={session._id} title={session.date} meta={`${session.startTime}–${session.endTime} IST · ${session.status}`} />
                            ))}
                            {!futureSessions.length && <p className="empty">No future created sessions in this month.</p>}
                            {futureSessions.length > 6 && <small>Additional sessions are available in Attendance.</small>}
                            <button disabled={disabled} onClick={() => navigate('attendance-admin')}>Open attendance</button>
                        </article>
                        <article className="card stack">
                            <h2>Upcoming assignment deadlines</h2>
                            <small>Published assignments · first catalogue page.</small>
                            {deadlines.slice(0, 6).map(assignment => (
                                <Row key={assignment._id} title={assignment.title} meta={`${overviewDate(assignment.dueAt)} IST · max ${assignment.maxMarks}`} />
                            ))}
                            {!deadlines.length && <p className="empty">No future deadlines on this page.</p>}
                            {(detail.assignments.hasMore || deadlines.length > 6) && <small>More assignments may be available in the assignment desk.</small>}
                            <button disabled={disabled} onClick={() => navigate('assignments-admin')}>Open assignments &amp; feedback</button>
                        </article>
                        <ExamPreview exams={detail.exams} loadedAt={detail.loadedAt} busy={disabled} onOpen={() => navigate('exams-admin')} />
                    </div>
                </>
            )}
        </section>
    );
}

export function LearningOverview({ orgId, onExpired, role, child, navigate, busy }) {
    const d = useDesk(orgId, onExpired);
    const staff = role === 'admin' || role === 'tutor';
    const links = staff
        ? [
            ['courses', role === 'admin' ? 'Courses & batches' : 'My teaching batches'],
            ...(role === 'admin' ? [['people', 'People & connections']] : []),
            ['attendance-admin', 'Attendance'],
            ['assignments-admin', 'Assignments & feedback'],
            ['exams-admin', 'Examinations']
        ]
        : [
            ...(role === 'student' ? [['assignments', 'My assignments']] : []),
            ['guardian-requests', 'Guardian connections'],
            ['attendance', 'Attendance'],
            ['academic-progress', 'Learning progress'],
            ['examinations', 'Exams & results']
        ];
    return (
        <section className="stack">
            <State {...d} />
            {staff ? (
                <StaffOverview d={d} role={role} busy={busy} navigate={navigate} />
            ) : (
                <LearnerOverview d={d} role={role} child={child} busy={busy} navigate={navigate} />
            )}
            <article className="card stack">
                <h2>Academic tools</h2>
                <div className="row">
                    {links.map(([screen, title]) => (
                        <button key={screen} disabled={busy || d.busy} onClick={() => navigate(screen)}>{title}</button>
                    ))}
                </div>
            </article>
        </section>
    );
}
