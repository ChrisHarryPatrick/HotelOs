import { ShiftInput, assessWeek, workedMinutes } from './overtime';

const at = (date: string, h: number, m = 0) => new Date(`${date}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00Z`);
const shift = (id: string, employeeId: string, date: string, from: number, to: number, extra: Partial<ShiftInput> = {}): ShiftInput => ({ id, employeeId, date, shiftStart: at(date, from), shiftEnd: new Date(at(date, 0).getTime() + (to > from ? to : to + 24) * 3_600_000), ...extra });
const days = ['2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19'];

describe('workedMinutes', () => {
  it('is the shift length, less a recorded break', () => {
    expect(workedMinutes(shift('a', 'e', days[0], 8, 16))).toBe(480);
    expect(workedMinutes(shift('a', 'e', days[0], 8, 16, { breakStart: at(days[0], 12), breakEnd: at(days[0], 12, 30) }))).toBe(450);
    expect(workedMinutes(shift('a', 'e', days[0], 22, 6))).toBe(480);
  });
  it('takes the standard lunch off shifts longer than five hours when no break is recorded', () => {
    expect(workedMinutes(shift('a', 'e', days[0], 9, 17.5), 30)).toBe(480);
    expect(workedMinutes(shift('a', 'e', days[0], 9, 13), 30)).toBe(240);
    expect(workedMinutes(shift('a', 'e', days[0], 9, 17.5, { breakStart: at(days[0], 12), breakEnd: at(days[0], 13) }), 30)).toBe(450);
  });
  it('ignores a break with only one end recorded', () => expect(workedMinutes(shift('a', 'e', days[0], 8, 16, { breakStart: at(days[0], 12) }))).toBe(480));
});

describe('assessWeek', () => {
  it('a normal week is fine', () => {
    const r = assessWeek(days.slice(0, 5).map((d, i) => shift('s' + i, 'e1', d, 8, 16)), 480);
    expect(r.employees.e1).toMatchObject({ workedMinutes: 2400, overtimeMinutes: 0, level: 'near', longShifts: 0 });
    expect(Object.values(r.shifts).every(s => s.reason === null)).toBe(true);
  });
  it('flags a long shift and counts the part beyond the standard shift', () => {
    const r = assessWeek([shift('long', 'e1', days[1], 8, 18)], 480);
    expect(r.shifts.long).toMatchObject({ workedMinutes: 600, overtimeMinutes: 120, reason: 'long-shift' });
    expect(r.employees.e1).toMatchObject({ level: 'overtime', longShifts: 1, weeklyOvertimeMinutes: 0 });
  });
  it('counts everything past 40 hours in the week as overtime, on the days that cross the line', () => {
    const r = assessWeek(days.slice(0, 6).map((d, i) => shift('s' + i, 'e1', d, 8, 16)), 480);
    expect(r.employees.e1).toMatchObject({ workedMinutes: 2880, weeklyOvertimeMinutes: 480, level: 'overtime' });
    expect(r.shifts.s4.overtimeMinutes).toBe(0);
    expect(r.shifts.s5).toMatchObject({ overtimeMinutes: 480, reason: 'weekly' });
  });
  it('splits a shift that crosses 40 hours', () => {
    const r = assessWeek([...days.slice(0, 4).map((d, i) => shift('s' + i, 'e1', d, 8, 18)), shift('x', 'e1', days[4], 8, 16)], 600);
    expect(r.shifts.x).toMatchObject({ overtimeMinutes: 480, reason: 'weekly' });
    const r2 = assessWeek([...days.slice(0, 3).map((d, i) => shift('s' + i, 'e1', d, 8, 18)), shift('y', 'e1', days[3], 8, 18), shift('z', 'e1', days[4], 8, 12)], 600);
    expect(r2.shifts.z.overtimeMinutes).toBe(240);
  });
  it('warns when someone is near the limit but not over', () => {
    const near = assessWeek([...days.slice(0, 4).map((d, i) => shift('s' + i, 'e1', d, 8, 16)), shift('n', 'e1', days[4], 8, 13)], 480);
    expect(near.employees.e1).toMatchObject({ workedMinutes: 2220, level: 'near' });
  });
  it('keeps people apart', () => {
    const r = assessWeek([shift('a', 'e1', days[0], 8, 20), shift('b', 'e2', days[0], 8, 16)], 480);
    expect(r.employees.e1.level).toBe('overtime');
    expect(r.employees.e2.level).toBe('ok');
  });
});

describe('with the standard 9:00 to 5:30 shift and 30 minute lunch', () => {
  it('five of those is exactly 40 paid hours, not overtime', () => {
    const r = assessWeek(days.slice(0, 5).map((d, i) => shift('s' + i, 'e1', d, 9, 17.5)), 480, 30);
    expect(r.employees.e1).toMatchObject({ workedMinutes: 2400, overtimeMinutes: 0 });
    expect(Object.values(r.shifts).every(x => x.reason === null)).toBe(true);
  });
  it('an hour more on one day is an hour of overtime', () => {
    const r = assessWeek([shift('x', 'e1', days[1], 9, 18.5)], 480, 30);
    expect(r.shifts.x).toMatchObject({ workedMinutes: 540, overtimeMinutes: 60, reason: 'long-shift' });
  });
  it('a sixth day pushes the whole day into weekly overtime', () => {
    const r = assessWeek(days.slice(0, 6).map((d, i) => shift('s' + i, 'e1', d, 9, 17.5)), 480, 30);
    expect(r.shifts.s5).toMatchObject({ overtimeMinutes: 480, reason: 'weekly' });
  });
});
