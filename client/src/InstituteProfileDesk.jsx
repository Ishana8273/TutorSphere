import { ProfileCompletion } from './OnboardingDesk';

const definitions = [
    ['About the institute', [
        ['description', 'Description and educational mission', 1000, 'textarea'],
        ['establishmentYear', 'Establishment year', 4]
    ]],
    ['Academic information', [
        ['educationLevels', 'Education levels and curriculum', 200],
        ['subjects', 'Subjects and specializations', 300],
        ['teachingMode', 'Teaching mode', 20, 'select']
    ]],
    ['Official contact information', [
        ['contactEmail', 'Official email', 254, 'email'],
        ['contactPhone', 'Official phone', 30, 'tel'],
        ['city', 'City and region', 120],
        ['website', 'Website (HTTPS)', 300, 'url']
    ]],
    ['Operations', [
        ['operatingHours', 'Operating hours', 200],
        ['preferredLanguage', 'Preferred language', 60]
    ]]
];

function ProfileField({ definition, value, busy }) {
    const [name, label, max, kind] = definition;
    return (
        <label>
            {label}
            {kind === 'textarea' ? (
                <textarea
                    name={name}
                    defaultValue={value}
                    maxLength={max}
                    rows={4}
                    disabled={busy}
                />
            ) : kind === 'select' ? (
                <select name={name} defaultValue={value} disabled={busy}>
                    <option value="">Not specified</option>
                    <option value="online">Online</option>
                    <option value="offline">Offline</option>
                    <option value="hybrid">Hybrid</option>
                </select>
            ) : (
                <input
                    name={name}
                    type={kind || 'text'}
                    defaultValue={value}
                    maxLength={max}
                    inputMode={name === 'establishmentYear' ? 'numeric' : undefined}
                    pattern={name === 'establishmentYear' ? '[0-9]{4}' : undefined}
                    disabled={busy}
                />
            )}
        </label>
    );
}

export default function InstituteProfileDesk({ profile, busy, onSave }) {
    const solo = profile.type === 'solo';
    const title = solo ? 'Teaching profile' : 'Institute profile';

    function submit(event) {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const body = Object.fromEntries(definitions.flatMap(([, fields]) =>
            fields.map(([key]) => [key, String(form.get(key) ?? '').trim()])
        ));
        onSave(body);
    }

    return (
        <section className="stack" aria-label={`${title} settings`}>
            <article className="hero">
                <small>{solo ? 'YOUR INDEPENDENT TEACHING SPACE' : 'YOUR LEARNING COMMUNITY'}</small>
                <h2>{profile.name}</h2>
                <p>{title} · Administrator settings</p>
                <p>
                    {solo
                        ? 'Describe your teaching practice and learning priorities.'
                        : 'Describe your centre and its academic priorities.'}
                </p>
            </article>
            <article className="card stack">
                <p>
                    All fields are optional. {solo
                        ? 'Only the independent workspace owner acting as administrator can edit these settings.'
                        : 'These settings are available only to administrators of this institute.'}
                    {' '}Use professional contact information, not private student or guardian details.
                </p>
                <p>The workspace name and permissions are unchanged by this form.</p>
            </article>
            <ProfileCompletion
                title={title}
                fields={definitions.flatMap(([, fields]) => fields)}
                values={profile.fields}
            />
            <form className="stack" onSubmit={submit}>
                {definitions.map(([heading, fields]) => (
                    <article className="card form" key={heading}>
                        <h2>
                            {solo && heading === 'About the institute'
                                ? 'About your teaching practice'
                                : heading}
                        </h2>
                        {fields.map(definition => (
                            <ProfileField
                                key={definition[0]}
                                definition={definition}
                                value={profile.fields[definition[0]] ?? ''}
                                busy={busy}
                            />
                        ))}
                    </article>
                ))}
                <button className="primary" disabled={busy}>
                    {solo ? 'Save teaching profile' : 'Save institute profile'}
                </button>
            </form>
        </section>
    );
}
