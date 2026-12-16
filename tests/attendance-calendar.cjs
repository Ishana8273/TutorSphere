const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Load the same ES module in projects with either Node module configuration.
const file = path.resolve(__dirname, '../client/src/components/ui/attendanceCalendarModel.js');
const source = fs.readFileSync(file, 'utf8');

(async () => {
    const model = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
    const {
        isAttendanceMonth,
        attendanceTodayIST,
        shiftAttendanceMonth,
        attendanceMonthLabel,
        attendanceStatusOptions,
        buildAttendanceCalendar,
        attendanceRowsForDay
    } = model;
    const days = (month, rows, mode) => buildAttendanceCalendar(month, rows, mode).filter(Boolean);
    let passed = 0;
    function test(name, run) {
        run();
        passed++;
        console.log('PASS', name);
    }
    test('Valid month format and range', () => {
        assert.ok(isAttendanceMonth('2026-12'));
        assert.ok(!isAttendanceMonth('2026-13'));
        assert.ok(!isAttendanceMonth('2026-2'));
        assert.ok(!isAttendanceMonth('0999-12'));
    });
    test('Month navigation crosses year boundaries', () => {
        assert.equal(shiftAttendanceMonth('2026-12', 1), '2027-01');
        assert.equal(shiftAttendanceMonth('2027-01', -1), '2026-12');
    });
    test('Month navigation respects API year bounds', () => {
        assert.equal(shiftAttendanceMonth('1000-01', -1), null);
        assert.equal(shiftAttendanceMonth('9999-12', 1), null);
        assert.equal(shiftAttendanceMonth('invalid', 1), null);
    });
    test('Month labels are stable', () => {
        assert.equal(attendanceMonthLabel('2026-12'), 'December 2026');
    });
    test('IST day rolls over before UTC midnight', () => {
        assert.equal(attendanceTodayIST(new Date('2026-12-31T18:29:59Z')), '2026-12-31');
        assert.equal(attendanceTodayIST(new Date('2026-12-31T18:30:00Z')), '2027-01-01');
    });
    test('Leap year and century rules', () => {
        assert.equal(days('2024-02').length, 29);
        assert.equal(days('2026-02').length, 28);
        assert.equal(days('2100-02').length, 28);
        assert.equal(days('2000-02').length, 29);
    });
    test('Monday-first calendar aligns dates and complete weeks', () => {
        const cells = buildAttendanceCalendar('2026-12');
        assert.equal(cells[0], null);
        assert.equal(cells[1].date, '2026-12-01');
        assert.equal(cells.length % 7, 0);
        assert.equal(cells.filter(Boolean).at(-1).date, '2026-12-31');
    });
    test('Sunday start uses six leading cells and six weeks when needed', () => {
        const cells = buildAttendanceCalendar('2026-03');
        assert.equal(cells.slice(0, 6).every(cell => cell === null), true);
        assert.equal(cells[6].date, '2026-03-01');
        assert.equal(cells.length, 42);
    });
    const rows = Object.freeze([
        Object.freeze({ sessionId: 'a', date: '2026-12-04', status: 'present' }),
        Object.freeze({ sessionId: 'b', date: '2026-12-04', status: 'late' }),
        Object.freeze({ sessionId: 'c', date: '2026-12-04', status: 'present' }),
        Object.freeze({ sessionId: 'd', date: '2026-12-05', status: 'absent' }),
        Object.freeze({ sessionId: 'e', date: '2026-12-05', status: 'excused' })
    ]);
    test('Multiple sessions on one date retain counts by status', () => {
        const day = days('2026-12', rows)[3];
        assert.equal(day.count, 3);
        assert.equal(day.counts.present, 2);
        assert.equal(day.counts.late, 1);
    });
    test('Absent and excused remain distinct', () => {
        const day = days('2026-12', rows)[4];
        assert.equal(day.counts.absent, 1);
        assert.equal(day.counts.excused, 1);
    });
    test('An empty day never becomes an absence', () => {
        const day = days('2026-12', rows)[0];
        assert.equal(day.count, 0);
        assert.equal(day.counts.absent, undefined);
    });
    test('Invalid dates and other months do not enter calendar', () => {
        const result = days('2026-12', [
            { date: '2026-11-30', status: 'present' },
            { date: '2026-12-32', status: 'present' },
            { date: '2026-12-1', status: 'present' }
        ]);
        assert.equal(result.reduce((sum, day) => sum + day.count, 0), 0);
    });
    test('Teaching calendar uses session lifecycle rather than learner status', () => {
        const day = days('2026-12', [
            { date: '2026-12-01', status: 'open' },
            { date: '2026-12-01', status: 'finalized' }
        ], 'teaching')[0];
        assert.equal(day.counts.open, 1);
        assert.equal(day.counts.finalized, 1);
        assert.equal(day.counts.present, undefined);
    });
    test('Unexpected status is neutral, not present or absent', () => {
        const day = days('2026-12', [
            { date: '2026-12-01', status: 'unexpected' },
            { date: '2026-12-01', status: 'open' }
        ])[0];
        assert.equal(day.counts.other, 2);
        assert.equal(day.counts.absent, undefined);
        assert.ok(attendanceStatusOptions('learner').some(status => status.key === 'other'));
    });
    test('Selecting a date preserves all original records for that date', () => {
        assert.deepEqual(attendanceRowsForDay(rows, '2026-12-04').map(row => row.sessionId), ['a', 'b', 'c']);
        assert.equal(attendanceRowsForDay(rows, '2026-12-04')[0], rows[0]);
    });
    test('Show all dates restores original array without modifying it', () => {
        assert.equal(attendanceRowsForDay(rows, ''), rows);
        assert.deepEqual(attendanceRowsForDay(rows, '2026-12-30'), []);
        assert.equal(rows.length, 5);
    });
    console.log(`${passed} attendance calendar tests passed.`);
})().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
