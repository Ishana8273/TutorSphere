import {
    attendanceMonthLabel,
    attendanceStatusOptions,
    attendanceTodayIST,
    buildAttendanceCalendar,
    shiftAttendanceMonth
} from './attendanceCalendarModel';
import './attendanceCalendar.css';

const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export default function AttendanceCalendar({
    month,
    records,
    mode,
    selectedDay,
    onSelectDay,
    onMonthChange,
    onRefresh,
    busy,
    error
}) {
    const loaded = Array.isArray(records);
    const today = attendanceTodayIST();
    const previous = shiftAttendanceMonth(month, -1);
    const next = shiftAttendanceMonth(month, 1);
    const current = today.slice(0, 7);
    const cells = buildAttendanceCalendar(month, records || [], mode);
    const options = attendanceStatusOptions(mode);
    const legend = options.filter(option => option.key !== 'other' ||
        cells.some(cell => cell?.counts.other));
    const count = cells.reduce((sum, cell) => sum + (cell?.count || 0), 0);
    const selected = cells.find(cell => cell?.date === selectedDay);
    const noun = mode === 'teaching' ? 'class session' : 'finalized record';

    return (
        <article className="card ts-attendance-calendar" aria-busy={Boolean(busy)}>
            <header className="ts-calendar-header">
                <div>
                    <small className="ts-calendar-eyebrow">Attendance calendar · IST</small>
                    <h2>{attendanceMonthLabel(month)}</h2>
                    <p>{mode === 'teaching'
                        ? 'Choose a date, then open a class session to view or mark attendance.'
                        : 'Choose a date to view finalized attendance records.'}</p>
                </div>
                <div className="ts-calendar-navigation">
                    <button type="button" disabled={busy || !previous}
                        aria-label="Previous month" onClick={() => onMonthChange(previous)}>
                        ‹
                    </button>
                    <button type="button" disabled={busy || month === current}
                        onClick={() => onMonthChange(current)}>This month</button>
                    <button type="button" disabled={busy || !next}
                        aria-label="Next month" onClick={() => onMonthChange(next)}>
                        ›
                    </button>
                    <button type="button" disabled={busy} onClick={onRefresh}>Refresh</button>
                </div>
            </header>
            <div className="ts-calendar-grid">
                {weekdays.map(day => (
                    <div key={day} className="ts-calendar-weekday">{day}</div>
                ))}
                {cells.map((cell, index) => {
                    if (!cell) return <div key={`blank-${index}`} className="ts-calendar-blank" aria-hidden="true" />;
                    const details = legend.filter(option => cell.counts[option.key]);
                    const description = loaded
                        ? (details.map(option => `${cell.counts[option.key]} ${option.label}`).join(', ') || 'No returned records')
                        : 'Records not loaded';
                    return (
                        <button
                            key={cell.date}
                            type="button"
                            className={`ts-calendar-day${selectedDay === cell.date ? ' is-selected' : ''}${cell.date === today ? ' is-today' : ''}`}
                            disabled={busy || !loaded}
                            aria-label={`${cell.date}: ${description}`}
                            aria-pressed={selectedDay === cell.date}
                            aria-current={cell.date === today ? 'date' : undefined}
                            onClick={() => onSelectDay(cell.date)}
                        >
                            <span className="ts-calendar-day-number">{cell.day}</span>
                            <span className="ts-calendar-counts" aria-hidden="true">
                                {details.map(option => (
                                    <span key={option.key} className={`ts-calendar-indicator ts-cal-${option.key}`}>
                                        {option.short}{cell.counts[option.key]}
                                    </span>
                                ))}
                            </span>
                        </button>
                    );
                })}
            </div>
            <div className="ts-calendar-legend" aria-label="Calendar status legend">
                {legend.map(option => (
                    <span key={option.key}>
                        <span className={`ts-calendar-indicator ts-cal-${option.key}`}>{option.short}</span>
                        {option.label}
                    </span>
                ))}
            </div>
            <div className="ts-calendar-footer">
                <p role="status">
                    {!loaded ? (error ? 'Records unavailable. Refresh to retry.' : 'Waiting for monthly records…')
                        : selected ? `${selected.date}: ${selected.count} ${noun}${selected.count === 1 ? '' : 's'}`
                        : `${count} ${noun}${count === 1 ? '' : 's'} this month`}
                </p>
                <button type="button" disabled={busy || !selectedDay || !loaded}
                    onClick={() => onSelectDay('')}>Show all dates</button>
            </div>
            <small className="ts-calendar-note">
                {mode === 'learner'
                    ? 'A blank date means no finalized attendance record was returned, not an absence.'
                    : 'A blank date means no class session was returned for the selected batch. Open is not a learner attendance status.'}
            </small>
        </article>
    );
}
