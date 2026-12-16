import { useEffect, useRef, useState } from 'react';
import './ui.css';

export default function ActionPanel({ title, editing = false, children }) {
    const [open, setOpen] = useState(editing);
    const summaryRef = useRef(null);

    // Edit forms are keyed by their record ID in AcademicWorkspace.
    // Opening a selected record brings its editor into keyboard focus.
    useEffect(() => {
        if (editing) {
            summaryRef.current?.focus();
        }
    }, [editing]);

    return (
        <details
            className="card ts-action-panel"
            open={open}
            onToggle={event => setOpen(event.currentTarget.open)}
        >
            <summary className="ts-action-summary" ref={summaryRef}>
                <span className="ts-action-title">{title}</span>
                <span className="ts-action-indicator" aria-hidden="true" />
            </summary>
            <div className="ts-action-content">
                {children}
            </div>
        </details>
    );
}
