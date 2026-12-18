import { busyMinutes, stoppedSessions } from './busy-time';

const at = (hhmm: string) => new Date(`2026-12-16T${hhmm}:00Z`);
const job = (a: string, b: string) => ({ startedAt: at(a), completedAt: at(b) });

describe('busyMinutes', () => {
  it('adds up jobs done one after another', () => {
    expect(busyMinutes([job('09:00', '09:35'), job('09:40', '10:00')])).toBe(55);
  });
  it('counts time once when rooms are worked together', () => {
    expect(busyMinutes([job('09:00', '10:00'), job('09:00', '09:30'), job('09:45', '10:15')])).toBe(75);
  });
  it('ignores jobs without both times', () => {
    expect(busyMinutes([{ startedAt: null, completedAt: at('10:00') }, { startedAt: at('09:00'), completedAt: null }])).toBe(0);
  });
});

describe('stoppedSessions', () => {
  const h = (event: string, t: string) => ({ event, createdAt: at(t) });
  it('keeps stretches that ended with a stop and drops starts made by mistake', () => {
    const s = stoppedSessions([h('TASK_STARTED', '09:00'), h('TASK_STOPPED', '09:10'), h('TASK_STARTED', '09:20'), h('TASK_START_UNDONE', '09:21'), h('TASK_STARTED', '10:00')]);
    expect(busyMinutes(s)).toBe(10);
  });
});
