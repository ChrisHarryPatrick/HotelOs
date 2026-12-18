export interface SummaryRow {
  guestName: string;
  arrive: string;
  depart: string;
  nights: number;
  rooms: number;
  roomType: string;
  adults: number;
  children: number;
  confirmNumber: string;
  itineraryNumber: string | null;
  roomNumber: string | null;
  stage: ReportStage | null;
  // loyalty (Rewards) number printed in the Standard Guest List, when there is one; never shown on screen
  memberNumber?: string | null;
}

export type ReportStage = 'IN_HOUSE' | 'CHECKED_OUT' | 'PRE_ARRIVAL' | 'NONE';
export type ReportKind = 'IN_HOUSE_SUMMARY' | 'GUEST_LIST';

export interface ParsedSummary {
  kind: ReportKind;
  cancelled: string[];
  hotel: string | null;
  generatedAtUtc: string | null;
  rows: SummaryRow[];
  warnings: string[];
}

const MONTHS: Record<string, string> = {
  Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06',
  Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12',
};

const DATE = '(\\d{2} [A-Z][a-z]{2} \\d{4})';
const ROW_RE = new RegExp(
  `^\\s+(\\S.*?)\\s{2,}${DATE}\\s+${DATE}\\s+(\\d+)\\s+(\\d+)\\s+([A-Z0-9]+)\\s+[\\d.,]+\\s+\\S+\\s+(\\d+)\\s+(\\d+)\\s+([A-Z0-9]{8,})(?:\\s+([A-Z0-9]{8,}))?`,
);
const DATE_TOKEN_RE = new RegExp(DATE, 'g');
const GROUP_HEADER_RE = new RegExp(`^${DATE}\\s*$`);
const GENERATED_RE = /(\d{2} [A-Z][a-z]{2} \d{4}) (\d{2}:\d{2}) UTC/;

export function toIsoDate(printed: string): string | null {
  const m = /^(\d{2}) ([A-Z][a-z]{2}) (\d{4})$/.exec(printed);
  if (!m || !MONTHS[m[2]]) return null;
  const iso = `${m[3]}-${MONTHS[m[2]]}-${m[1]}`;
  const d = new Date(iso + 'T00:00:00Z');
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso ? null : iso;
}

export function parseInHouseSummary(text: string): ParsedSummary {
  const warnings: string[] = [];
  const rows: SummaryRow[] = [];
  const seen = new Set<string>();
  let hotel: string | null = null;
  let generatedAtUtc: string | null = null;

  const lines = text.split(/\r?\n/);
  lines.forEach((line, idx) => {
    const lineNo = idx + 1;
    if (!hotel) {
      const h = /^\s*HOTEL\s*:\s*(.+?)\s*$/.exec(line);
      if (h) hotel = h[1].replace(/â€™|’/g, "'");
    }
    if (!generatedAtUtc) {
      const g = GENERATED_RE.exec(line);
      if (g) {
        const iso = toIsoDate(g[1]);
        if (iso) generatedAtUtc = `${iso}T${g[2]}:00Z`;
      }
    }
    if (GROUP_HEADER_RE.test(line.trim()) && !/^\s/.test(line)) return;

    const dateTokens = line.match(DATE_TOKEN_RE) ?? [];
    if (dateTokens.length < 2) return;

    const m = ROW_RE.exec(line);
    if (!m) {
      warnings.push(`Line ${lineNo} looks like a reservation but could not be read, so it was not imported.`);
      return;
    }
    const arrive = toIsoDate(m[2]);
    const depart = toIsoDate(m[3]);
    if (!arrive || !depart) {
      warnings.push(`Line ${lineNo} has an unreadable date, so it was not imported.`);
      return;
    }
    const nights = Number(m[4]);
    const calc = Math.round((Date.parse(depart + 'T00:00:00Z') - Date.parse(arrive + 'T00:00:00Z')) / 86_400_000);
    if (calc !== nights) {
      warnings.push(`Confirm ${m[9]}: report says ${nights} nights but the dates span ${calc}; the dates were used.`);
    }
    const row: SummaryRow = {
      guestName: m[1].trim().replace(/\s+/g, ' '),
      arrive,
      depart,
      nights: calc,
      rooms: Number(m[5]),
      roomType: m[6],
      adults: Number(m[7]),
      children: Number(m[8]),
      confirmNumber: m[9],
      itineraryNumber: m[10] ?? null,
      roomNumber: null,
      stage: null,
    };
    if (seen.has(row.confirmNumber)) {
      warnings.push(`Confirm ${row.confirmNumber} appears more than once; only the first was kept.`);
      return;
    }
    seen.add(row.confirmNumber);
    rows.push(row);
  });

  if (rows.length === 0) warnings.push('No reservations were found. Is this an In House Summary report?');
  return { kind: 'IN_HOUSE_SUMMARY', cancelled: [], hotel, generatedAtUtc, rows, warnings };
}
