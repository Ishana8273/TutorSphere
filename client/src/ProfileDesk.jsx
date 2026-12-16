import { useState } from 'react';
import { ProfileCompletion } from './OnboardingDesk';

const definitions = {
    student: {
        title: 'Student profile',
        description: 'Tell us about your learning interests and goals.',
        fields: [
            ['grade', 'Class / grade', 60],
            ['educationBoard', 'Education board or curriculum', 80],
            ['subjects', 'Subjects of interest', 200],
            ['learningGoals', 'Learning goals', 500, true],
            ['preferredLanguage', 'Preferred language', 60]
        ]
    },
    tutor: {
        title: 'Tutor profile',
        description: 'Describe your teaching background and interests. These are self-reported details.',
        fields: [
            ['qualifications', 'Qualifications', 200],
            ['specialization', 'Specialization', 120],
            ['subjects', 'Subjects taught', 200],
            ['experience', 'Teaching experience', 100],
            ['teachingMode', 'Teaching mode (online, offline or both)', 60],
            ['biography', 'Professional biography', 1000, true]
        ]
    },
    parent: {
        title: 'Parent / guardian profile',
        description: 'Share your communication and learning support preferences.',
        fields: [
            ['preferredLanguage', 'Preferred language', 60],
            ['communicationPreference', 'Communication preference', 60],
            ['supportGoals', 'Learning support goals', 500, true]
        ]
    }
};

function RoleForm({ role, profile, busy, onSave }) {
    const definition = definitions[role];

    return (
        <article className="card stack">
            <h2>{definition.title}</h2>
            <p>{definition.description}</p>
            <form
                className="form"
                onSubmit={event => {
                    event.preventDefault();
                    const values = new FormData(event.currentTarget);
                    const body = Object.fromEntries(
                        definition.fields.map(([field]) => [
                            field,
                            String(values.get(field)).trim()
                        ])
                    );
                    onSave(role, body);
                }}
            >
                {definition.fields.map(([field, label, max, multiline]) => (
                    <label key={field}>
                        {label}
                        {multiline ? (
                            <textarea
                                name={field}
                                defaultValue={profile[field] ?? ''}
                                maxLength={max}
                                rows={4}
                                disabled={busy}
                            />
                        ) : (
                            <input
                                name={field}
                                defaultValue={profile[field] ?? ''}
                                maxLength={max}
                                disabled={busy}
                            />
                        )}
                    </label>
                ))}
                <button className="primary" disabled={busy}>
                    Save {definition.title.toLowerCase()}
                </button>
            </form>
        </article>
    );
}

export default function ProfileDesk({ profile, busy, onSave, onBack, revision }) {
    const available = Object.keys(profile.profiles).filter(
        role => Object.hasOwn(definitions, role)
    );
    const [selected, setSelected] = useState(available[0] ?? '');
    const role = available.includes(selected) ? selected : available[0];

    return (
        <section className="stack" aria-label="My personal profile">
            <article className="hero">
                <small>YOUR LEARNING IDENTITY</small>
                <h2>{profile.firstName} {profile.lastName}</h2>
                <p>{profile.email}</p>
                <p>Keep your personal learning and teaching details up to date.</p>
            </article>
            <article className="card stack">
                <h2>Profile settings</h2>
                <p>All fields are optional and private to your account. Do not enter passwords, identity documents or children's personal details.</p>
                <p>Profile information does not grant institute membership, verify qualifications or connect you to a child. Account name and email are read-only here.</p>
                {available.length > 0 && (
                    <label>
                        Profile type
                        <select
                            value={role}
                            disabled={busy}
                            onChange={event => setSelected(event.target.value)}
                        >
                            {available.map(key => (
                                <option key={key} value={key}>
                                    {definitions[key].title}
                                </option>
                            ))}
                        </select>
                    </label>
                )}
                <button className="outline" disabled={busy} onClick={onBack}>
                    Back to learning workspaces
                </button>
            </article>
            {available.map(key => (
                <ProfileCompletion
                    key={key}
                    title={definitions[key].title}
                    fields={definitions[key].fields}
                    values={profile.profiles[key]}
                />
            ))}
            {role && (
                <RoleForm
                    key={`${role}-${revision}`}
                    role={role}
                    profile={profile.profiles[role]}
                    busy={busy}
                    onSave={onSave}
                />
            )}
        </section>
    );
}
