import { DEFAULT_SHIFT_RULES, elapsedMinutes, rulesFromSettings, standardPaidMinutes, validateRules } from './shift-rules';

describe('shift rules', () => {
  it('defaults to 9:00 to 5:30 with a 30 minute lunch, which is 8 paid hours', () => {
    expect(DEFAULT_SHIFT_RULES).toEqual({ startTime: '09:00', endTime: '17:30', lunchMinutes: 30 });
    expect(standardPaidMinutes(DEFAULT_SHIFT_RULES)).toBe(480);
    expect(rulesFromSettings(undefined)).toEqual(DEFAULT_SHIFT_RULES);
    expect(rulesFromSettings({ shiftRules: { startTime: 'nope' } })).toEqual(DEFAULT_SHIFT_RULES); // bad saved data never breaks the schedule
  });
  it('uses what the hotel saved', () => expect(rulesFromSettings({ shiftRules: { startTime: '07:00', endTime: '15:30', lunchMinutes: 30 } }).startTime).toBe('07:00'));
  it('handles an overnight shift', () => expect(elapsedMinutes('22:00', '06:30')).toBe(510));
  it('checks the numbers', () => {
    expect(validateRules({ startTime: '08:00', endTime: '16:30', lunchMinutes: 30 })).toEqual({ startTime: '08:00', endTime: '16:30', lunchMinutes: 30 });
    for (const bad of [{ startTime: '9:00', endTime: '17:30', lunchMinutes: 30 }, { startTime: '09:00', endTime: '25:00', lunchMinutes: 30 }, { startTime: '09:00', endTime: '17:30', lunchMinutes: -5 }, { startTime: '09:00', endTime: '17:30', lunchMinutes: 30.5 }, { startTime: '09:00', endTime: '17:30', lunchMinutes: 121 }, { startTime: '09:00', endTime: '09:00', lunchMinutes: 30 }, { startTime: '09:00', endTime: '09:45', lunchMinutes: 30 }, null]) expect(() => validateRules(bad)).toThrow();
  });
});
