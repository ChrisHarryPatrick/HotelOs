import { findPairs } from './guest-history.service';
import { memberHash } from './guest-match';

const d = (s: string) => new Date(s + 'T00:00:00Z');
const st = (confirmationNumber: string, guestName: string, roomNumber: string, arrive: string, depart: string, member: string | null = null) =>
  ({ confirmationNumber, guestName, memberHash: memberHash(member), roomNumber, arrive: d(arrive), depart: d(depart) });

describe('guest history pairs', () => {
  it('finds same-room same-day hand-overs between look-alike guests, like one person re-booking again and again', () => {
    const pairs = findPairs([
      st('1', 'HARPER, QUINN', '117', '2026-11-15', '2026-11-16', '100000001A'),
      st('2', 'HARPER, SAGE', '117', '2026-11-16', '2026-11-17', '100000002B'),
      st('3', 'Bennett, Sage', '117', '2026-11-17', '2026-11-18', '100000003C'),
      st('4', 'Fisher, Nora', '117', '2026-11-18', '2026-11-19'),
    ]);
    expect(pairs.map(p => `${p.departingConfirm}>${p.arrivingConfirm}:${p.level}`)).toEqual(['1>2:POSSIBLE', '2>3:POSSIBLE']);
    expect(pairs[0].reasons).toContain('different Rewards numbers');
  });

  it('ignores a gap day, another room, and shows names shortened', () => {
    const pairs = findPairs([
      st('1', 'Walsh, Devon', '155', '2026-11-19', '2026-11-20'),
      st('2', 'Walsh, Devon', '155', '2026-11-21', '2026-11-22'),
      st('3', 'Walsh, Devon', '156', '2026-11-20', '2026-11-21'),
      st('4', 'Walsh, Devon', '155', '2026-11-20', '2026-11-21'),
    ]);
    expect(pairs.map(p => `${p.departingConfirm}>${p.arrivingConfirm}`).sort()).toEqual(['1>4', '4>2']);
    expect(pairs[0]).toMatchObject({ departingName: 'Walsh, D.', level: 'LIKELY' });
  });
});
