import { memberHash, nameKey, scoreSameGuest } from './guest-match';

describe('guest matching', () => {
  const m = (x: string) => memberHash(x);

  it('reads reordered and re-cased names as the same name words', () => {
    expect(nameKey('HARPER, QUINN')).toBe(nameKey('Quinn Harper'));
    expect(nameKey('harper, sage')).not.toBe(nameKey('Bennett, Sage'));
  });

  it('never hashes a malformed Rewards number and does not keep the number itself', () => {
    expect(memberHash('')).toBeNull();
    expect(memberHash('12345')).toBeNull();
    expect(m('100000001A')).toMatch(/^[0-9a-f]{32}$/);
    expect(m('100000001A')).not.toContain('100000001');
  });

  it('calls the same name LIKELY, never certain', () => {
    const r = scoreSameGuest({ guestName: 'Walsh, Devon', member: null }, { guestName: 'WALSH, DEVON', member: null })!;
    expect(r.level).toBe('LIKELY');
    expect(r.confidence).toBeLessThan(1);
  });

  it('treats a shared Rewards number as strong but still below certain', () => {
    const r = scoreSameGuest({ guestName: 'Walsh, Devon', member: m('100000004D') }, { guestName: 'Walsh, D', member: m('100000004D') })!;
    expect(r.level).toBe('STRONG');
    expect(r.confidence).toBeLessThan(1);
  });

  it('flags a shared first name with different Rewards numbers as only possible, with the counter-signal', () => {
    const r = scoreSameGuest({ guestName: 'HARPER, SAGE', member: m('100000002B') }, { guestName: 'Bennett, Sage', member: m('100000003C') })!;
    expect(r.level).toBe('POSSIBLE');
    expect(r.signals).toContain('DIFFERENT_REWARDS_NUMBER');
  });

  it('finds nothing in common between unrelated guests', () => {
    expect(scoreSameGuest({ guestName: 'Fisher, Nora', member: null }, { guestName: 'Lopez, Ray', member: null })).toBeNull();
  });
});
