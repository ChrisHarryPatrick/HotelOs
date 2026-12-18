// Writes two made-up "Standard Guest List" PDFs for the demo hotel: today's list and two months of past stays.
// The room numbers and the named guests match packages/database/prisma/seed.ts.
import { writeFileSync } from 'node:fs';

const TIMEZONE = 'America/New_York';
const now = new Date();
const today = Date.parse(new Intl.DateTimeFormat('en-CA', { timeZone: TIMEZONE }).format(now));
const printed = offset => new Date(today + offset * 86_400_000)
  .toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' });

const roomsByType = {
  NK1: ['101', '102', '103', '201', '202', '203', '301', '302', '303', '401', '402'],
  NQQ1: ['104', '105', '204', '205', '304', '305', '403', '404', '405', '601', '602', '603', '604', '701', '702'],
  SU1: ['501', '502', '503', '504', '703', '704'],
  SU2: ['801', '802'],
};
const typeOf = room => Object.keys(roomsByType).find(type => roomsByType[type].includes(room));

const stay = (name, status, arrive, depart, room, { type = typeOf(room), member = '', booking = 'Confirmed' } = {}) =>
  ({ name, status, arrive, depart, room, type, member, booking });
const inHouse = (name, arrive, depart, room, extra) => stay(name, 'In House', arrive, depart, room, extra);
const departed = (name, arrive, room, extra) => stay(name, 'Checked', arrive, 0, room, extra);
const arriving = (name, depart, room, extra) => stay(name, 'Pre-Arrival', 0, depart, room, extra);
const booked = (name, arrive, depart, room, extra) => stay(name, 'None', arrive, depart, room, extra);
const noRoom = type => ({ type });

const todaysList = [
  // leaving today
  inHouse('Hale, Dakota', -3, 0, '101'),
  departed('Walsh, Devon', -2, '102'),
  departed('Brennan, Owen', -1, '201'),
  departed('Castillo, Renee', -4, '202'),
  inHouse('Thompson, David', -3, 0, '301'),
  departed('Iverson, Paul', -2, '302'),
  inHouse('Foster, Linda', -3, 0, '403'),
  departed('Mensah, Ama', -5, '404'),
  inHouse('King, Robert', -3, 0, '503'),
  departed('Sato, Kenji', -1, '603'),
  inHouse('Ortiz, Marisol', -6, 0, '704', { member: '100000001A' }),

  // staying over
  inHouse('Williams, Sarah', -1, 1, '104'),
  inHouse('Novak, Ivan', -2, 2, '105'),
  inHouse('Dubois, Claire', -1, 2, '204'),
  inHouse('Haddad, Omar', -6, 1, '205'),
  inHouse('Okafor, Chidi', -4, 3, '303'),
  inHouse('Petrenko, Oksana', -3, 1, '304'),
  inHouse('Reyes, Camila', -1, 4, '401'),
  inHouse('Sullivan, Grace', -10, 5, '402'),
  inHouse('Mr & Mrs Chen', -1, 3, '501'),
  inHouse('Kowalski, Piotr', -2, 1, '502'),
  inHouse('Ortega Villanueva, Sebastian', -8, 6, '601'),
  inHouse('Larsen, Freya', -1, 1, '602'),
  inHouse('Gupta, Rohan', -5, 2, '701'),
  inHouse('Moreau, Julien', -2, 3, '702'),
  inHouse('Abbott, Nora', -1, 2, '703'),
  inHouse('Delgado, Mateo', -12, 9, '801', { member: '100000002B' }),

  // arriving today with a room
  arriving('Hale, Julie', 3, '101'),
  arriving('Walsh, Devon', 2, '102'),
  arriving('Porter, James', 1, '201'),
  arriving('Thompson, David', 3, '301'),
  arriving('Marisol Ortiz', 2, '704', { member: '100000001A' }),
  arriving('Nakamura, Yui', 4, '403'),

  // arriving today, waiting for a room
  arriving('Lindqvist, Nils', 2, '', noRoom('NQQ1')),
  arriving('Banerjee, Asha', 6, '', noRoom('SU1')),
  arriving('Fischer, Lukas', 1, '', noRoom('NK1')),
  arriving('Romero, Valentina', 3, '', noRoom('NK1')),
  arriving('Whitfield, Marcus', 1, '', noRoom('NQQ1')),
  arriving('Adeyemi, Tunde', 5, '', noRoom('NQQ1')),
  arriving('Keller, Hannah', 2, '', noRoom('SU2')),

  // later bookings
  booked('Ibrahim, Layla', 1, 4, '202'),
  booked('Vance, Theodore', 1, 3, '302'),
  booked('Zhang, Wei', 2, 5, '404'),
  booked('Murray, Fiona', 1, 2, '603'),
  booked('Santana, Diego', 2, 6, '503'),
  booked('Byrne, Aoife', 3, 7, '201'),
  booked('Kaplan, Ruth', 1, 3, '', noRoom('NK1')),
  booked('Osei, Kwame', 2, 4, '', noRoom('NQQ1')),
  booked('Marino, Luca', 3, 8, '', noRoom('NQQ1')),
  booked('Jensen, Astrid', 5, 7, '', noRoom('SU1')),
  booked('Cruz, Isabel', 7, 9, '', noRoom('NK1')),
  booked('Holm, Sigrid', 10, 14, '', noRoom('NQQ1')),
  booked('Ali, Yusuf', 14, 21, '', noRoom('SU2')),
  booked('Price, Morgan', 21, 23, '', noRoom('NK1')),

  // cancelled and no-show
  booked('Grant, Elliot', 0, 2, '', { type: 'NK1', booking: 'Cancelled' }),
  booked('Varga, Eszter', 1, 3, '', { type: 'NQQ1', booking: 'Cancelled' }),
  booked('Nolan, Peter', 4, 6, '', { type: 'SU1', booking: 'Cancelled' }),
  stay('Quinn, Harper', 'No Show', -1, 0, '', { type: 'NK1', booking: 'Cancelled' }),
  stay('Bose, Anika', 'No Show', -1, 1, '', { type: 'NQQ1', booking: 'Cancelled' }),
];

// Fixed seed, so every run makes the same past guests
let seed = 7;
const random = below => {
  seed = (seed * 48271) % 2147483647;
  return seed % below;
};

const firstNames = ['Alex', 'Bianca', 'Carlos', 'Dana', 'Emeka', 'Farah', 'Gavin', 'Helena', 'Ines', 'Jonah', 'Kira', 'Liam',
  'Mira', 'Nadia', 'Oscar', 'Priya', 'Quentin', 'Rosa', 'Stefan', 'Tamsin', 'Umar', 'Vera', 'Wyatt', 'Ximena', 'Yara', 'Zane'];
const lastNames = ['Ashford', 'Bellamy', 'Carver', 'Donovan', 'Ellery', 'Fontaine', 'Garrison', 'Holloway', 'Ingram', 'Jarvis',
  'Kendrick', 'Lowell', 'Merritt', 'Norwood', 'Oakes', 'Prescott', 'Quimby', 'Radford', 'Sterling', 'Thorne', 'Underhill',
  'Vickers', 'Winslow', 'Yardley'];

const taken = new Set();
const strangerNextTo = neighbour => {
  for (;;) {
    const first = firstNames[random(firstNames.length)];
    const last = lastNames[random(lastNames.length)];
    const name = `${last}, ${first}`;
    if (!taken.has(name) && !neighbour.includes(first) && !neighbour.includes(last)) {
      taken.add(name);
      return name;
    }
  }
};

// Guests who booked again for the same room as they were checking out: these are what the import asks about.
// Each is [room, days ago, earlier booking, later booking].
const returning = [
  ['104', 9, ['Morrison, Dakota'], ['Morrison, Julie']],
  ['105', 16, ['Morrison, Julie'], ['Julie Morrison']],
  ['204', 6, ['Becker, Anton'], ['Becker, Anton']],
  ['205', 21, ['Becker, Anton'], ['Becker, Anton']],
  ['303', 12, ['Rhodes, Imani', '100000003C'], ['Imani Rhodes', '100000003C']],
  ['304', 27, ['Rhodes, Imani', '100000003C'], ['Rhodes, Imani', '100000003C']],
  ['401', 8, ['Sokolov, Mila'], ['Mila Sokolov']],
  ['402', 33, ['Flores, Hector', '100000004D'], ['Flores, Hector', '100000004D']],
  ['501', 14, ['Wu, Lian'], ['Wu, Chen']],
  ['502', 40, ['Hughes, Bram', '100000005E'], ['Hughes, Bram', '100000006F']],
  ['601', 11, ['Diallo, Fatou'], ['Diallo, Fatou']],
  ['602', 25, ['Romano, Elio'], ['Romano, Elio']],
  ['701', 37, ['Kaur, Simran', '100000007G'], ['Simran Kaur', '100000007G']],
  ['702', 19, ['Peters, Joan'], ['Peters, Gary']],
  ['103', 30, ['Lund, Maja'], ['Lund, Maja']],
  ['203', 44, ['Banks, Terrell'], ['Banks, Terrell']],
];

const HISTORY_DAYS = 60;

function pastStays() {
  const stays = [];
  for (const room of Object.values(roomsByType).flat()) {
    const firstToday = Math.min(0, ...todaysList.filter(s => s.room === room && s.booking === 'Confirmed').map(s => s.arrive));
    const past = (name, arrive, depart, member) => stays.push(stay(name, 'Checked', arrive, depart, room, { member }));
    const pairs = returning.filter(r => r[0] === room);
    // a returning guest who is still waiting for a room, so the import can suggest the one they had before
    if (room === '305') pairs.push(['305', 13, null, ['Lindqvist, Nils']]);

    let end = firstToday - random(2);
    let neighbour = '';
    while (end > -HISTORY_DAYS) {
      const pair = pairs.find(([, ago]) => -ago < end && -ago >= end - 7);
      if (pair) {
        const [, ago, earlier, later] = pair;
        pairs.splice(pairs.indexOf(pair), 1);
        past(later[0], -ago, end, later[1]);
        if (earlier) {
          const before = -ago - 1 - random(3);
          past(earlier[0], before, -ago, earlier[1]);
          end = before - random(2);
          neighbour = earlier[0];
        } else {
          end = -ago - random(2);
          neighbour = later[0];
        }
        continue;
      }
      const arrive = end - 1 - random(random(5) === 0 ? 7 : 3);
      neighbour = strangerNextTo(neighbour);
      past(neighbour, arrive, end);
      end = arrive - random(3);
    }
  }
  return stays.sort((a, b) => b.arrive - a.arrive || a.room.localeCompare(b.room));
}

const [, , month, year] = now.toUTCString().split(' ');
const stamp = `${String(now.getUTCDate()).padStart(2, '0')} ${month} ${year} ${now.toISOString().slice(11, 16)} UTC`;

function rowLines(s, confirmation) {
  // a long name runs over onto the next line, as it does in the real report
  const [name, rest] = s.name.length > 20 ? [s.name.slice(0, s.name.lastIndexOf(' ')), s.name.slice(s.name.lastIndexOf(' ') + 1)] : [s.name, ''];
  const row = `${name.padEnd(21)}${confirmation}   ${s.booking.padEnd(12)}${s.status.padEnd(13)}${printed(s.arrive).padEnd(15)}` +
    `${printed(s.depart).padEnd(15)}CH     RACK        90.00              ${s.type.padEnd(7)}${s.room.padEnd(9)}1,0  ${s.member.padEnd(12)}0.00`;
  return rest ? [row, rest] : [row];
}

const PER_PAGE = 55;
const escape = text => text.replace(/[\\()]/g, '\\$&');

function writeReport(file, title, stays, code) {
  const pages = [[]];
  stays.forEach((s, i) => {
    const lines = rowLines(s, `12345${code}${String(i + 1).padStart(6, '0')}`);
    if (pages.at(-1).length + lines.length > PER_PAGE) pages.push([]);
    pages.at(-1).push(...lines);
  });

  const contents = pages.map((rows, i) => [
    `Standard Guest List Report: ${title}                                                  Page ${i + 1} of ${pages.length}`,
    '',
    `Hotel: The Grand Hotel (12345)                          Currency: USD        ${stamp}`,
    '',
    'Guest Name           Confirmation    Status      Secondary    Arrival Date   Departure',
    '',
    ...rows,
  ]).map(lines => `BT /F1 7 Tf 9 TL 20 570 Td\n${lines.map(l => `(${escape(l)}) Tj T*\n`).join('')}ET`);

  // objects 1-3 are the catalog, page tree and font; each page then takes two
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${contents.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] /Count ${contents.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>',
    ...contents.flatMap((content, i) => [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 900 600] /Contents ${5 + i * 2} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`,
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    ]),
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((object, i) => {
    const offset = pdf.length;
    pdf += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;

  writeFileSync(file, pdf, 'latin1');
  console.log(`Wrote ${file}: ${stays.length} reservations, ${pages.length} pages`);
}

writeReport('sample-guest-history.pdf', `Last ${HISTORY_DAYS} days`, pastStays(), 'EH');
writeReport('sample-guest-list.pdf', 'Today', todaysList, 'EF');
