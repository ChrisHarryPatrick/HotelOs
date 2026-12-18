import { parseInHouseSummary, toIsoDate } from './inhouse-summary-parser';

const HEADER = `
                                                                                                          Page 1 of 2
In House Summary: Today
                                                                                                          Currency: USD

                                                                                                   15 Dec 2026 16:58 UTC

CHAIN : Example Hotels (0001)
HOTEL : Example Inn by Brand Harbor View - Testville

Date     Guest                      Arrive Date    Depart Date   Nights   Rooms   Room Type   Avg Rate   Rate Plan   Adult   Child     Confirm #        Itinerary #   GTD Type   Mkt Segment
`;

const row = (name: string, a: string, d: string, n: number, type = 'NK1', confirm = '11111EF000001', rooms = 1) =>
  `         ${name.padEnd(26)} ${a}   ${d}      ${n}        ${rooms}       ${type}        50.00      LPWI        1       0      ${confirm}   0001B000000001                  H`;

describe('parseInHouseSummary', () => {
  it('reads reservations, ignoring group headers and repeated page headers', () => {
    const text = `${HEADER}
10 Dec 2026
${row('Doe, Jane', '10 Dec 2026', '17 Dec 2026', 7, 'NK1', '11111EF000001')}
${row('Roe, Rick', '10 Dec 2026', '16 Dec 2026', 6, 'NQQ1', '11111EF000002')}

${HEADER}
15 Dec 2026
${row('Poe, Pat', '15 Dec 2026', '01 Jan 2027', 17, 'SU3', '11111EF000003')}
`;
    const out = parseInHouseSummary(text);
    expect(out.rows).toHaveLength(3);
    expect(out.rows[0]).toMatchObject({ guestName: 'Doe, Jane', arrive: '2026-12-10', depart: '2026-12-17', nights: 7, roomType: 'NK1', confirmNumber: '11111EF000001' });
    expect(out.rows[2]).toMatchObject({ depart: '2027-01-01', roomType: 'SU3' });
    expect(out.warnings).toEqual([]);
    expect(out.generatedAtUtc).toBe('2026-12-15T16:58:00Z');
    expect(out.hotel).toContain('Testville');
  });

  it('warns about a reservation line it cannot read instead of dropping it silently', () => {
    const bad = '         Broken, Row                10 Dec 2026   17 Dec 2026   seven   x';
    const out = parseInHouseSummary(`${HEADER}\n${row('Doe, Jane', '10 Dec 2026', '17 Dec 2026', 7)}\n${bad}\n`);
    expect(out.rows).toHaveLength(1);
    expect(out.warnings.some(w => w.includes('could not be read'))).toBe(true);
  });

  it('uses the dates when the printed night count disagrees, and says so', () => {
    const out = parseInHouseSummary(`${HEADER}\n${row('Doe, Jane', '10 Dec 2026', '17 Dec 2026', 5)}\n`);
    expect(out.rows[0].nights).toBe(7);
    expect(out.warnings[0]).toContain('11111EF000001');
  });

  it('keeps only the first of a duplicated confirmation number and warns', () => {
    const out = parseInHouseSummary(`${HEADER}\n${row('A, A', '10 Dec 2026', '12 Dec 2026', 2)}\n${row('B, B', '10 Dec 2026', '13 Dec 2026', 3)}\n`);
    expect(out.rows).toHaveLength(1);
    expect(out.warnings.some(w => w.includes('more than once'))).toBe(true);
  });

  it('flags a document with no reservations', () => {
    expect(parseInHouseSummary('hello').warnings[0]).toContain('No reservations');
  });

  it('rejects impossible dates', () => {
    expect(toIsoDate('31 Feb 2026')).toBeNull();
    expect(toIsoDate('15 Dec 2026')).toBe('2026-12-15');
  });
});
