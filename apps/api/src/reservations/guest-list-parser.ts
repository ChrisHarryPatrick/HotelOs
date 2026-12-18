import { ParsedSummary, ReportStage, SummaryRow, toIsoDate } from './inhouse-summary-parser';

const MONTHS: Record<string, string> = {
  Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06',
  Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12',
};

const US_DATE = '([A-Z][a-z]{2} \\d{1,2}, \\d{4})';
const TIME = '\\d{1,2}:\\d{2} [AP]M';
const CONFIRM = '\\d{5}E[A-Z]\\d{6}';
const CONFIRM_RE = new RegExp(`(?<![A-Za-z0-9])${CONFIRM}(?![A-Za-z0-9])`);

const ROW_RE = new RegExp(
  `^(.*?)\\s*(${CONFIRM})\\s+(Confirmed|Cancelled|Canceled|Tentative)\\s+(In House|None|Checked|Pre-Arrival|No Show)` +
  `\\s+${US_DATE}(?:\\s+${TIME})?\\s+${US_DATE}(?:\\s+${TIME})?\\s+[A-Z]{2}\\s+\\S+\\s+[\\d,]+\\.\\d{2}(.*)$`,
);
const TAIL_RE = /(?:^|\s)([A-Z]{1,4}\d[A-Z]?\d?)(?:\s+(\d{3,4}))?\s+(\d+),(\d+)(?:\s|$)/;
const MEMBER_RE = /(?:^|\s)(\d{8,10}[A-Z])(?:\s|$)/;
const PAGE_HEADER_RE = /^(Standard Guest List Report|Hotel:|Guest Name|Report Criteria)/;
const GENERATED_RE = /(\d{1,2} [A-Z][a-z]{2} \d{4}) (\d{2}:\d{2}) UTC/;

export function usDateToIso(printed: string): string | null {
  const m = /^([A-Z][a-z]{2}) (\d{1,2}), (\d{4})$/.exec(printed);
  if (!m || !MONTHS[m[1]]) return null;
  const iso = `${m[3]}-${MONTHS[m[1]]}-${m[2].padStart(2, '0')}`;
  const d = new Date(iso + 'T00:00:00Z');
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso ? null : iso;
}

const STAGES: Record<string, ReportStage> = {
  'In House': 'IN_HOUSE',
  Checked: 'CHECKED_OUT',
  'Pre-Arrival': 'PRE_ARRIVAL',
  None: 'NONE',
};

export function parseGuestList(text: string): ParsedSummary {
  const warnings: string[] = [];
  const rows: SummaryRow[] = [];
  const cancelled: string[] = [];
  const seen = new Set<string>();
  let hotel: string | null = null;
  let generatedAtUtc: string | null = null;
  let current: { row: SummaryRow | null; confirmIdx: number } | null = null;

  text.split(/\r?\n/).forEach((line, idx) => {
    const lineNo = idx + 1;
    if (PAGE_HEADER_RE.test(line.trim())) {
      current = null;
      if (!hotel) {
        const h = /^Hotel:\s*(.+?)\s*\(\d+\)/.exec(line.trim());
        if (h) hotel = h[1].replace(/â€™|’/g, "'");
      }
    }
    if (!generatedAtUtc) {
      const g = GENERATED_RE.exec(line);
      if (g) {
        const [d, mon, y] = g[1].split(' ');
        const iso = toIsoDate(`${d.padStart(2, '0')} ${mon} ${y}`);
        if (iso) generatedAtUtc = `${iso}T${g[2]}:00Z`;
      }
    }

    const hasConfirm = CONFIRM_RE.test(line);
    if (!hasConfirm) {
      if (current) {
        const extra = line.slice(0, current.confirmIdx).trim();
        if (/[A-Za-z]/.test(extra) && current.row) current.row.guestName = `${current.row.guestName} ${extra}`.replace(/\s+/g, ' ');
      }
      return;
    }

    const m = ROW_RE.exec(line);
    if (!m) {
      current = null;
      warnings.push(`Line ${lineNo} looks like a reservation but could not be read, so it was not imported.`);
      return;
    }
    const confirmNumber = m[2];
    const confirmIdx = line.indexOf(confirmNumber);
    const isCancelled = m[3] !== 'Confirmed' && m[3] !== 'Tentative';
    const arrive = usDateToIso(m[5]);
    const depart = usDateToIso(m[6]);

    if (seen.has(confirmNumber)) {
      current = null;
      warnings.push(`Confirm ${confirmNumber} appears more than once; only the first was kept.`);
      return;
    }
    seen.add(confirmNumber);

    if (isCancelled || m[4] === 'No Show') {
      current = null;
      cancelled.push(confirmNumber);
      return;
    }
    if (!arrive || !depart) {
      current = null;
      warnings.push(`Confirm ${confirmNumber} has an unreadable date, so it was not imported.`);
      return;
    }
    const tail = TAIL_RE.exec(m[7]);
    if (!tail) {
      current = null;
      warnings.push(`Confirm ${confirmNumber}: room type and guest counts could not be read, so it was not imported.`);
      return;
    }
    const nights = Math.round((Date.parse(depart + 'T00:00:00Z') - Date.parse(arrive + 'T00:00:00Z')) / 86_400_000);
    if (nights <= 0) {
      current = null;
      warnings.push(`Confirm ${confirmNumber}: departure is not after arrival, so it was not imported.`);
      return;
    }
    const row: SummaryRow = {
      guestName: m[1].trim().replace(/\s+/g, ' '),
      arrive,
      depart,
      nights,
      rooms: 1,
      roomType: tail[1],
      adults: Number(tail[3]),
      children: Number(tail[4]),
      confirmNumber,
      itineraryNumber: null,
      roomNumber: tail[2] ?? null,
      stage: STAGES[m[4]] ?? 'NONE',
      memberNumber: MEMBER_RE.exec(m[7].slice(tail.index + tail[0].length))?.[1] ?? null,
    };
    rows.push(row);
    current = { row, confirmIdx };
  });

  if (rows.length === 0) warnings.push('No reservations were found. Is this a Standard Guest List report?');
  return { kind: 'GUEST_LIST', cancelled, hotel, generatedAtUtc, rows, warnings };
}
