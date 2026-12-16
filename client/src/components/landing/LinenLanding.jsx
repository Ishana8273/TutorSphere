import { Component } from 'react';
import './linenLanding.css';

const roles = [
    {
        key: 'student',
        title: 'Student',
        heading: 'Know what to practise next.',
        description: 'Join your learning workspace through an invitation, see assignments and follow your academic progress.',
        action: 'Start learning',
        items: ['Assignments and feedback', 'Attendance history', 'Published examination results']
    },
    {
        key: 'tutor',
        title: 'Tutor',
        heading: 'Make every lesson count.',
        description: 'Teach independently or join an institute. Organize batches, evaluate assignments and guide learners.',
        action: 'Start teaching',
        items: ['Assigned batches', 'Attendance and assessment', 'Learner feedback']
    },
    {
        key: 'parent',
        title: 'Parent',
        heading: 'Be present for every step.',
        description: 'Connect with an authorized child and follow their academic journey through meaningful reports.',
        action: 'Join as a parent',
        items: ['Approved guardian connections', 'Attendance reports', 'Published learning results']
    },
    {
        key: 'institute',
        title: 'Institute',
        heading: 'Build a learning community.',
        description: 'Create a tutor account, establish an institute workspace and invite your teaching team and learners.',
        action: 'Create an institute',
        items: ['Courses and batches', 'Member invitations', 'Academic administration']
    }
];

const questions = [
    ['How do I join a class?', 'Register as a student, then accept an invitation from your tutor or institute. Your assigned learning workspace will show the academic information available to you.'],
    ['Can I teach independently?', 'Yes. Register as a tutor and create an independent teaching workspace, or accept an institute invitation.'],
    ['How can a parent see progress?', 'Join the learning workspace as a parent and request a guardian connection. Academic access requires the applicable guardian-link authorization.'],
    ['How do I establish an institute?', 'Select Institute when registering. After signing in, create an institute workspace and invite your teaching team.'],
    ['Can I book a tutor on this page?', 'Public tutor discovery and demo-class booking are not connected to the current backend. This page provides access to the existing learning workspaces.']
];

function asset(name) {
    return `${import.meta.env.BASE_URL}landing-pages/${name}`;
}

function Mark() {
    return (
        <svg className="ln-mark" viewBox="0 0 32 32" fill="none" aria-hidden="true">
            <rect width="32" height="32" rx="10" fill="#586B4E" />
            <path d="M16 25V14M16 17C8 18 7 9 7 9C16 8 16 17 16 17ZM16 15C16 7 25 6 25 6C26 14 16 15 16 15Z" stroke="#FBFAF5" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
    );
}

export default class LinenLanding extends Component {
    state = { role: 'student', scene: false, ready: false, failed: false, reduced: false };
    frame = null;
    timer = null;
    preference = null;

    componentDidMount() {
        this.preference = window.matchMedia('(prefers-reduced-motion: reduce)');
        this.updateMotion();
        this.preference.addEventListener('change', this.updateMotion);
        window.addEventListener('message', this.receiveScene);
    }

    componentWillUnmount() {
        window.removeEventListener('message', this.receiveScene);
        this.preference?.removeEventListener('change', this.updateMotion);
        window.clearTimeout(this.timer);
    }

    updateMotion = () => {
        const reduced = this.preference.matches;
        if (reduced) window.clearTimeout(this.timer);
        this.setState(previous => ({
            reduced,
            scene: reduced ? false : previous.scene,
            ready: reduced ? false : previous.ready
        }));
    };

    openScene = () => {
        if (this.state.reduced) return;
        this.setState({ scene: true, ready: false, failed: false });
        window.clearTimeout(this.timer);
        this.timer = window.setTimeout(this.failScene, 20000);
    };

    closeScene = () => {
        window.clearTimeout(this.timer);
        this.setState({ scene: false, ready: false });
    };

    failScene = () => {
        window.clearTimeout(this.timer);
        this.setState({ scene: false, ready: false, failed: true });
    };

    receiveScene = event => {
        if (!this.frame || event.source !== this.frame.contentWindow || event.origin !== 'null') return;
        const message = event.data;
        if (!message || message.source !== 'tutorsphere-grove-v1') return;
        switch (message.action) {
            case 'ready':
                window.clearTimeout(this.timer);
                this.setState({ ready: true });
                break;
            case 'failed':
                this.failScene();
                break;
            case 'login':
                if (!this.props.busy) this.props.onSignIn();
                break;
            case 'student':
            case 'tutor':
                if (!this.props.busy) this.props.onJoin(message.action);
                break;
            case 'home':
                document.getElementById('linen-home')?.scrollIntoView();
                break;
            case 'roles':
                document.getElementById('linen-roles')?.scrollIntoView();
                break;
            default:
                break;
        }
    };

    render() {
        const { busy, error, onSignIn, onJoin } = this.props;
        const { role, scene, ready, failed, reduced } = this.state;
        const selected = roles.find(item => item.key === role) || roles[0];
        return (
            <div className="ln-site" id="linen-home">
                <a className="ln-skip" href="#linen-content">Skip to content</a>
                <header className="ln-header">
                    <a className="ln-brand" href="#linen-home"><Mark />TutorSphere<span className="ln-brand-dot">.</span></a>
                    <nav className="ln-nav" aria-label="Explore TutorSphere">
                        <a href="#linen-how">How it works</a>
                        <a href="#linen-roles">Explore roles</a>
                        <a href="#linen-faq">FAQ</a>
                    </nav>
                    <div className="ln-header-actions">
                        <button className="ln-link" type="button" disabled={busy} onClick={onSignIn}>Sign in</button>
                        <button className="ln-primary" type="button" disabled={busy} onClick={() => onJoin('student')}>Get started <span aria-hidden="true">↗</span></button>
                    </div>
                </header>
                <main id="linen-content" tabIndex={-1}>
                    <section className="ln-hero" aria-labelledby="linen-title">
                        <div className="ln-hero-copy">
                            <p className="ln-kicker"><span /> A SPACE FOR EVERY LEARNER</p>
                            <h1 id="linen-title">Learning grows<br /><em>together.</em></h1>
                            <p className="ln-intro">Connect learners, educators and families in a space where every lesson, assessment and moment of progress matters.</p>
                            <div className="ln-actions">
                                <button className="ln-primary" type="button" disabled={busy} onClick={() => onJoin('student')}>Start your journey <span aria-hidden="true">↗</span></button>
                                <a className="ln-secondary" href="#linen-roles">Explore workspaces <span aria-hidden="true">↓</span></a>
                            </div>
                            {busy && <p className="ln-message" role="status">Restoring session…</p>}
                            {error && <p className="ln-message ln-error" role="alert">{error}</p>}
                        </div>
                        <div className="ln-art">
                            <img className="ln-grove" src={asset('grove.webp')} alt="" width="1200" height="600" fetchPriority="high" />
                            <span className="ln-art-label">THE LEARNING GROVE <span>01 / STUDIO</span></span>
                            <button className="ln-portrait ln-portrait-student" type="button" disabled={busy} onClick={() => onJoin('student')}>
                                <img src={asset('student.webp')} alt="" width="640" height="320" />
                                <span className="ln-portrait-caption"><span><small>FOR LEARNERS</small>Learn with clarity</span><span className="ln-arrow" aria-hidden="true">↗</span></span>
                            </button>
                            <button className="ln-portrait ln-portrait-tutor" type="button" disabled={busy} onClick={() => onJoin('tutor')}>
                                <img src={asset('tutor.webp')} alt="" width="640" height="320" />
                                <span className="ln-portrait-caption"><span><small>FOR EDUCATORS</small>Teach with purpose</span><span className="ln-arrow" aria-hidden="true">↗</span></span>
                            </button>
                            <span className="ln-art-note">Rooted in learning.<br />Growing through connection.</span>
                        </div>
                    </section>
                    <div className="ln-scene-tools">
                        <span>Inspired by the original Linen Stone botanical scene.</span>
                        {!reduced && <button type="button" className="ln-secondary" onClick={scene ? this.closeScene : this.openScene} aria-expanded={scene} aria-controls="linen-scene">{scene ? 'Close 3D grove' : 'Experience the 3D grove'} <span aria-hidden="true">{scene ? '−' : '✳'}</span></button>}
                        {reduced && <span>Reduced motion is enabled.</span>}
                    </div>
                    {failed && <p className="ln-message" role="status">The 3D scene is unavailable on this device. You can continue using the lightweight landing page.</p>}
                    <div id="linen-scene" hidden={!scene}>
                        {scene && <section className="ln-scene" aria-label="Optional interactive botanical scene">
                            {!ready && <p role="status" className="ln-message">Preparing the original 3D scene…</p>}
                            <iframe ref={node => { this.frame = node; }} src={asset('inner-green-3d.html')} title="TutorSphere interactive 3D grove" sandbox="allow-scripts" referrerPolicy="no-referrer" />
                        </section>}
                    </div>
                    <section className="ln-path ln-section" id="linen-how">
                        <p className="ln-kicker">01 / HOW IT WORKS</p>
                        <h2>From the first lesson<br />to <em>steady progress.</em></h2>
                        <div className="ln-steps">
                            {[
                                ['01', 'Choose your role', 'Create a student, tutor, parent or institute account.'],
                                ['02', 'Connect your workspace', 'Accept an invitation or establish your own teaching organization.'],
                                ['03', 'Learn with purpose', 'Follow attendance, assignments, assessments and feedback.']
                            ].map(([number, title, description]) => (
                                <article key={number}><span>{number} /</span><h3>{title}</h3><p>{description}</p></article>
                            ))}
                        </div>
                    </section>
                    <section className="ln-roles ln-section" id="linen-roles">
                        <div>
                            <p className="ln-kicker">02 / YOUR WORKSPACE</p>
                            <h2>One classroom.<br /><em>Four perspectives.</em></h2>
                            <div className="ln-role-buttons" role="group" aria-label="Choose a role">
                                {roles.map(item => <button key={item.key} type="button" aria-pressed={role === item.key} onClick={() => this.setState({ role: item.key })}>{item.title}</button>)}
                            </div>
                            <div className="ln-role-copy" aria-live="polite">
                                <h3>{selected.heading}</h3>
                                <p>{selected.description}</p>
                            </div>
                            <button type="button" className="ln-primary" disabled={busy} onClick={() => onJoin(role)}>{selected.action} <span aria-hidden="true">↗</span></button>
                        </div>
                        <article className="ln-sample" aria-label={`${selected.title} workspace capabilities`}>
                            <p className="ln-kicker">{selected.title.toUpperCase()} / WORKSPACE</p>
                            <h3>Made for your next step.</h3>
                            <p>Explore what your authorized workspace supports.</p>
                            {selected.items.map((item, index) => <div className="ln-sample-row" key={item}><span>{String(index + 1).padStart(2, '0')}</span>{item}<span aria-hidden="true">↗</span></div>)}
                            <small>Illustrative capabilities · No live student records displayed</small>
                        </article>
                    </section>
                    <section className="ln-faq ln-section" id="linen-faq">
                        <div><p className="ln-kicker">03 / QUESTIONS</p><h2>Good to <em>know.</em></h2></div>
                        <div>{questions.map(([question, answer]) => <details key={question}><summary>{question}</summary><p>{answer}</p></details>)}</div>
                    </section>
                </main>
                <footer className="ln-footer">
                    <div><p className="ln-kicker">LET'S GROW TOGETHER</p><h2>Ready for your next class?</h2></div>
                    <button className="ln-primary" type="button" disabled={busy} onClick={() => onJoin('student')}>Get started ↗</button>
                    <div className="ln-footer-bottom"><a className="ln-brand" href="#linen-home"><Mark />TutorSphere.</a><span>Learning first. Always.</span><a href="#linen-home">Back to top ↑</a></div>
                </footer>
            </div>
        );
    }
}
