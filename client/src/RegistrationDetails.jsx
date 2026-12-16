import { useState } from 'react';

const personalFields = {
    student: [
        ['grade', 'Class / grade or academic level', 60],
        ['educationBoard', 'Education board or curriculum', 80],
        ['subjects', 'Subjects of interest', 200],
        ['learningGoals', 'Learning goals', 500, 'textarea'],
        ['preferredLanguage', 'Preferred language', 60]
    ],
    tutor: [
        ['qualifications', 'Qualifications', 200],
        ['specialization', 'Specialization', 120],
        ['subjects', 'Subjects taught', 200],
        ['experience', 'Teaching experience', 100],
        ['teachingMode', 'Teaching mode', 60, 'mode'],
        ['biography', 'Professional biography', 1000, 'textarea']
    ],
    parent: [
        ['preferredLanguage', 'Preferred language', 60],
        ['communicationPreference', 'Communication preference', 60],
        ['supportGoals', 'Learning support goals', 500, 'textarea']
    ]
};

const instituteFields = [
    ['description', 'Educational mission', 1000, 'textarea'],
    ['establishmentYear', 'Establishment year', 4, 'year'],
    ['educationLevels', 'Education levels and curriculum', 200],
    ['subjects', 'Subjects and specializations', 300],
    ['teachingMode', 'Teaching mode', 20, 'mode'],
    ['contactEmail', 'Official email', 254, 'email'],
    ['contactPhone', 'Official phone', 30, 'tel'],
    ['city', 'City and region', 120],
    ['website', 'Website (HTTPS)', 300, 'url'],
    ['operatingHours', 'Operating hours', 200],
    ['preferredLanguage', 'Preferred language', 60]
];

function OptionalField({ prefix, definition, busy }) {
    const [field, label, max, kind] = definition;
    const name = `${prefix}.${field}`;

    return (
        <label>
            {label}
            {kind === 'textarea' ? (
                <textarea
                    name={name}
                    rows={3}
                    maxLength={max}
                    disabled={busy}
                />
            ) : kind === 'mode' ? (
                <select name={name} defaultValue="" disabled={busy}>
                    <option value="">Not specified</option>
                    <option value="online">Online</option>
                    <option value="offline">Offline</option>
                    <option value="hybrid">Hybrid</option>
                </select>
            ) : (
                <input
                    name={name}
                    type={kind === 'year' ? 'text' : kind || 'text'}
                    maxLength={max}
                    inputMode={kind === 'year' ? 'numeric' : undefined}
                    pattern={kind === 'year' ? '[0-9]{4}' : undefined}
                    disabled={busy}
                />
            )}
        </label>
    );
}

function PersonalFields({ role, busy }) {
    return (
        <div className="form">
            {personalFields[role].map(definition => (
                <OptionalField
                    key={definition[0]}
                    prefix={`profile.${role}`}
                    definition={definition}
                    busy={busy}
                />
            ))}
        </div>
    );
}

export function SignupDetails({ kind, busy }) {
    const [guardian, setGuardian] = useState(false);
    const role = kind === 'institute' ? 'tutor' : kind;
    const heading = {
        student: 'Your learning background',
        tutor: 'Your teaching background',
        parent: 'Your learning support preferences',
        institute: 'Your personal professional background'
    }[kind];

    return (
        <div className="form">
            <details className="stack" open>
                <summary>{heading} (optional)</summary>
                <p>These details are private to your account and can be edited after sign-in. Do not include identity documents or children's personal information.</p>
                <PersonalFields role={role} busy={busy} />
            </details>
            {kind === 'tutor' && (
                <>
                    <label className="check">
                        <input
                            type="checkbox"
                            name="guardian"
                            checked={guardian}
                            onChange={event => setGuardian(event.target.checked)}
                            disabled={busy}
                        />
                        I am also a parent or guardian (child access requires separate approval).
                    </label>
                    {guardian && (
                        <details className="stack" open>
                            <summary>Guardian profile (optional)</summary>
                            <PersonalFields role="parent" busy={busy} />
                        </details>
                    )}
                </>
            )}
            {kind === 'institute' && (
                <p>After verifying your email and signing in, choose Institute under Start a teaching workspace to enter your institute details.</p>
            )}
        </div>
    );
}

export function InstituteCreationDetails({ busy }) {
    return (
        <details className="stack">
            <summary>Institute profile details (optional)</summary>
            <p>Use official organization information. You can edit these details later from Administration → Institute profile.</p>
            <div className="form">
                {instituteFields.map(definition => (
                    <OptionalField
                        key={definition[0]}
                        prefix="instituteProfile"
                        definition={definition}
                        busy={busy}
                    />
                ))}
            </div>
        </details>
    );
}
