import { parseGuestList, usDateToIso } from './guest-list-parser';

const HEADER = `Standard Guest List Report: Today (15 Dec 2026)                                                    Page 1 of 2

Hotel: Example Inn by Brand Harbor View Hotel - Testville (12345)                          Currency: USD        15 Dec 2026 17:09 UTC

Guest Name         Confirmation    Status      Secondary   Arrival Date   Estimated   Departure      Estimated   GTD    Rate Plan   Rate    Company     Room   Room     Adult/
                   Number                      Status                     Arrival     Date           Departure   Type                                   Type   Number   Child
                                                                          Time                       Time
`;

const line = (name: string, confirm: string, status: string, sec: string, arr: string, dep: string, type: string, room: string, time = '') =>
  `${name.padEnd(19)}${confirm}   ${status.padEnd(12)}${sec.padEnd(12)}${arr.padEnd(15)}${time.padEnd(12)}${dep.padEnd(27)}CH     LPWI        50.00              ${type.padEnd(7)}${room.padEnd(9)}1,0      0.00`;

describe('parseGuestList', () => {
  it('reads room, stage and dates, and keeps cancelled rows out of the stays', () => {
    const text = `${HEADER}
${line('Doe, Jane', '12345EF000001', 'Confirmed', 'In House', 'Dec 10, 2026', 'Dec 17, 2026', 'NK1', '160')}

${line('Roe, Rick', '12345EF000002', 'Confirmed', 'Checked', 'Dec 10, 2026', 'Dec 15, 2026', 'NQQ1', '103')}
                                               Out
${line('Poe, Pat', '12345EF000003', 'Confirmed', 'None', 'Dec 15, 2026', 'Jan 1, 2027', 'SU3', '')}

${line('Gone, Gail', '12345EF000004', 'Cancelled', 'None', 'Dec 15, 2026', 'Dec 18, 2026', 'NK1', '')}
${line('Late, Lou', '12345EF000005', 'Cancelled', 'No Show', 'Dec 14, 2026', 'Dec 15, 2026', 'NK1', '141')}
${line('Soon, Sam', '12345EF000006', 'Confirmed', 'Pre-Arrival', 'Dec 15, 2026', 'Jan 6, 2027', 'NK1', '221', '04:00 PM')}
`;
    const out = parseGuestList(text);
    expect(out.warnings).toEqual([]);
    expect(out.kind).toBe('GUEST_LIST');
    expect(out.generatedAtUtc).toBe('2026-12-15T17:09:00Z');
    expect(out.hotel).toBe("Example Inn by Brand Harbor View Hotel - Testville");
    expect(out.rows.map(r => [r.confirmNumber, r.roomNumber, r.stage, r.arrive, r.depart, r.roomType])).toEqual([
      ['12345EF000001', '160', 'IN_HOUSE', '2026-12-10', '2026-12-17', 'NK1'],
      ['12345EF000002', '103', 'CHECKED_OUT', '2026-12-10', '2026-12-15', 'NQQ1'],
      ['12345EF000003', null, 'NONE', '2026-12-15', '2027-01-01', 'SU3'],
      ['12345EF000006', '221', 'PRE_ARRIVAL', '2026-12-15', '2027-01-06', 'NK1'],
    ]);
    expect(out.cancelled).toEqual(['12345EF000004', '12345EF000005']);
  });

  it('joins a guest name that wraps onto the next line, but not text after a page header', () => {
    const text = `${HEADER}
${line('Ortega Villanueva,', '12345EF000007', 'Confirmed', 'In House', 'Dec 10, 2026', 'Dec 17, 2026', 'NK1', '126')}
Paul
${line('Last, Lee', '12345EF000008', 'Confirmed', 'In House', 'Dec 10, 2026', 'Dec 17, 2026', 'NK1', '127')}

Standard Guest List Report: Today (15 Dec 2026)
Guest Name
Report Criteria:
`;
    const out = parseGuestList(text);
    expect(out.rows[0].guestName).toBe('Ortega Villanueva, Paul');
    expect(out.rows[1].guestName).toBe('Last, Lee');
  });

  it('warns about a reservation line it cannot read instead of dropping it silently', () => {
    const out = parseGuestList(`${HEADER}\nBroken, Row        12345EF000009   Confirmed   In House   Dec 10, 2026\n`);
    expect(out.rows).toHaveLength(0);
    expect(out.warnings.some(w => w.includes('could not be read'))).toBe(true);
  });

  it('keeps the first of a duplicated confirmation number', () => {
    const l = line('Doe, Jane', '12345EF000001', 'Confirmed', 'In House', 'Dec 10, 2026', 'Dec 17, 2026', 'NK1', '160');
    const out = parseGuestList(`${HEADER}\n${l}\n${l}\n`);
    expect(out.rows).toHaveLength(1);
    expect(out.warnings[0]).toContain('more than once');
  });

  it('converts printed US dates and rejects impossible ones', () => {
    expect(usDateToIso('Jan 6, 2027')).toBe('2027-01-06');
    expect(usDateToIso('Feb 31, 2027')).toBeNull();
  });

  it('reads the Rewards number when a row has one, and leaves it empty when not', () => {
    const withRewards = line('Doe, Jane', '12345EF000001', 'Confirmed', 'In House', 'Dec 10, 2026', 'Dec 17, 2026', 'NK1', '160') + '     Web     100000001A   Gold';
    const without = line('Roe, Rick', '12345EF000002', 'Confirmed', 'In House', 'Dec 10, 2026', 'Dec 17, 2026', 'NK1', '161');
    const out = parseGuestList(`${HEADER}\n${withRewards}\n${without}\n`);
    expect(out.rows.map(r => r.memberNumber ?? null)).toEqual(['100000001A', null]);
  });
});
