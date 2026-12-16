// Attendance dates are date-only IST strings, not browser-local timestamps.
export function isAttendanceMonth(value) {
    return typeof value === 'string' && /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(value);
}

export function attendanceTodayIST(now = new Date()) {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).formatToParts(now);
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return `${values.year}-${values.month}-${values.day}`;
}

export function shiftAttendanceMonth(month, offset) {
    if (!isAttendanceMonth(month) || !Number.isInteger(offset)) return null;
    const [year, number] = month.split('-').map(Number);
    const index = year * 12 + number - 1 + offset;
    const targetYear = Math.floor(index / 12);
    if (targetYear < 1000 || targetYear > 9999) return null;
    return `${targetYear}-${String(index % 12 + 1).padStart(2, '0')}`;
}

export function attendanceMonthLabel(month) {
    if (!isAttendanceMonth(month)) return '';
    const [year, number] = month.split('-').map(Number);
    return new Intl.DateTimeFormat('en-IN', {
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC'
    }).format(new Date(Date.UTC(year, number - 1, 1)));
}

const statuses = {
    learner: [
        { key: 'present', label: 'Present', short: 'P' },
        { key: 'absent', label: 'Absent', short: 'A' },
        { key: 'late', label: 'Late', short: 'L' },
        { key: 'excused', label: 'Excused', short: 'E' }
    ],
    teaching: [
        { key: 'open', label: 'Open', short: 'O' },
        { key: 'finalized', label: 'Finalized', short: 'F' }
    ]
};

export function attendanceStatusOptions(mode) {
    return [...(statuses[mode] || []), { key: 'other', label: 'Other status', short: '?' }];
}

export function buildAttendanceCalendar(month, records = [], mode = 'learner') {
    if (!isAttendanceMonth(month)) return [];
    const [year, number] = month.split('-').map(Number);
    const dayCount = new Date(Date.UTC(year, number, 0)).getUTCDate();
    const leading = (new Date(Date.UTC(year, number - 1, 1)).getUTCDay() + 6) % 7;
    const days = Array.from({ length: dayCount }, (_, index) => ({
        date: `${month}-${String(index + 1).padStart(2, '0')}`,
        day: index + 1,
        count: 0,
        counts: Object.create(null)
    }));
    const byDate = new Map(days.map(day => [day.date, day]));
    const allowed = new Set(attendanceStatusOptions(mode).map(status => status.key));
    for (const record of records) {
        const day = byDate.get(record.date);
        if (!day) continue;
        const status = allowed.has(record.status) ? record.status : 'other';
        day.count++;
        day.counts[status] = (day.counts[status] || 0) + 1;
    }
    const trailing = (7 - (leading + dayCount) % 7) % 7;
    return [...Array(leading).fill(null), ...days, ...Array(trailing).fill(null)];
}

export function attendanceRowsForDay(records, day) {
    return day ? records.filter(record => record.date === day) : records;
}
