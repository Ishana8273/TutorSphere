// Onboarding guidance never grants permissions or blocks academic tools.
const accountGuidance = {
    student: 'Ask your tutor or learning centre to invite your registered email, then open your student workspace.',
    tutor: 'Accept a teaching invitation or create an independent tutor or institute workspace.',
    parent: 'Accept a guardian invitation. Your tutor or centre must separately authorize each child connection.'
};

const roleNames = {
    student: 'Student',
    tutor: 'Tutor',
    parent: 'Parent / guardian'
};

// Count only known, non-empty saved fields. Optional fields stay optional.
export function ProfileCompletion({ title, fields, values }) {
    const missing = fields.filter(([key]) => {
        const value = values?.[key];
        return typeof value !== 'string' || !value.trim();
    });
    const total = fields.length;
    const completed = total - missing.length;
    const percent = total ? Math.round(completed * 100 / total) : 0;

    return (
        <article className="card stack">
            <div className="row">
                <h2>{title}</h2>
                <strong>{percent}%</strong>
            </div>
            <progress
                aria-label={`${title} completion`}
                value={completed}
                max={total || 1}
            />
            <p>{completed} of {total} optional fields saved.</p>
            {missing.length > 0 ? (
                <p>
                    Still available: {missing.map(([, label]) => label).join(', ')}.
                </p>
            ) : (
                <p>All suggested details are saved. You can update them whenever needed.</p>
            )}
            <small>This measures profile information only, not academic achievement or account permissions.</small>
        </article>
    );
}

export function AccountOnboarding({ roles, workspaceCount, invitationCount, busy, onProfile }) {
    const available = Object.keys(roleNames).filter(role => roles.includes(role));

    return (
        <article className="card stack" aria-label="Getting started">
            <small className="eyebrow">GETTING STARTED</small>
            <h2>Make TutorSphere your own.</h2>
            <p>Check your saved profile details, then choose the learning space that fits your role.</p>
            <button className="outline" disabled={busy} onClick={onProfile}>
                Check my profile completion
            </button>
            <div className="row">
                <strong>Learning spaces: {workspaceCount}</strong>
                <strong>Pending invitations: {invitationCount}</strong>
            </div>
            {invitationCount > 0 && (
                <p>Review your invitations below and accept only those you recognize.</p>
            )}
            {workspaceCount > 0 ? (
                <p>Choose an authorized workspace role below to continue learning or teaching.</p>
            ) : (
                available.map(role => (
                    <div key={role}>
                        <strong>{roleNames[role]}</strong>
                        <p>{accountGuidance[role]}</p>
                    </div>
                ))
            )}
            <small>You can skip profile details and return to them later.</small>
        </article>
    );
}

export function WorkspaceOnboarding({ role, canEditInstitute, busy, navigate }) {
    const recommendations = {
        admin: canEditInstitute
            ? ['institute-profile', 'Set up your institute', 'Review your educational mission, official contact details and teaching preferences.', 'Open institute profile']
            : ['people', 'Welcome your learners', 'Invite students and parents to your independent teaching space, then organize their batches.', 'Open people & connections'],
        tutor: ['courses', 'Prepare for your next lesson', 'Review assigned batches and their schedules before recording attendance or feedback.', 'Open my teaching batches'],
        student: ['assignments', 'Take your next learning step', 'Review your assigned learning tasks and their deadlines.', 'Open my assignments'],
        parent: ['attendance', 'Stay connected to learning', 'Choose an authorized child in Attendance. If no child is linked, ask your centre to verify the connection.', 'Open attendance']
    };
    if (!Object.hasOwn(recommendations, role)) return null;
    const [screen, title, description, action] = recommendations[role];

    return (
        <article className="card stack" aria-label="Recommended next action">
            <small className="eyebrow">NEXT LEARNING STEP</small>
            <h2>{title}</h2>
            <p>{description}</p>
            <button className="outline" disabled={busy} onClick={() => navigate(screen)}>
                {action}
            </button>
        </article>
    );
}
