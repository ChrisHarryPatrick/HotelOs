// Decides, day by day, whether the hotel can still clean every room it owes a guest if a time-off request is approved.
// "Owes" means: every check-out clean, and every stayover service the stay-length rules call for, from the uploaded guest list,
// never less than what recent weeks have actually involved on that weekday.
export type ImpactStatus = 'no_effect' | 'covered' | 'tight' | 'short' | 'unverified';

export interface ImpactDayInput {
  date: string;
  weekday: string;
  scheduled: number;
  employeeScheduled: boolean;
  lostMinutes: number;
  capacityPerHousekeeper: number;
  requiredMinutes: number | null;
  guestListCovers: boolean;
  checkouts: number | null;
  stayoverServices: number | null;
  guestListMinutes: number | null;
  lastSameWeekday: { date: string; minutes: number } | null;
  typicalMinutes: number | null;
  // Other housekeepers with time off still waiting for this same day
  othersPending: number;
  avgMinutesPerRoom: number;
}

export interface ImpactDay {
  date: string;
  weekday: string;
  status: ImpactStatus;
  basis: 'guest list' | 'in-house guests plus an estimate' | 'past weeks only' | 'none';
  housekeepersAfter: number;
  capacityHours: number | null;
  neededHours: number | null;
  shortHours: number;
  roomsAtRisk: number;
  checkouts: number | null;
  stayoverServices: number | null;
  lastSameWeekdayHours: number | null;
  lastSameWeekdayDate: string | null;
  typicalHours: number | null;
  alsoShortIfOthersApproved: boolean;
  notes: string[];
}

export type ImpactVerdict = 'safe' | 'caution' | 'risk' | 'no_effect';
const h = (m: number) => Math.round((m / 60) * 10) / 10;

export function assessDay(i: ImpactDayInput): ImpactDay {
  const housekeepersAfter = Math.max(0, i.scheduled - (i.employeeScheduled && i.lostMinutes >= i.capacityPerHousekeeper ? 1 : 0));
  const capacityAfter = Math.max(0, i.scheduled * i.capacityPerHousekeeper - (i.employeeScheduled ? Math.min(i.lostMinutes, i.capacityPerHousekeeper) : 0));
  const base = {
    date: i.date, weekday: i.weekday, housekeepersAfter, checkouts: i.checkouts, stayoverServices: i.stayoverServices,
    lastSameWeekdayHours: i.lastSameWeekday ? h(i.lastSameWeekday.minutes) : null, lastSameWeekdayDate: i.lastSameWeekday?.date ?? null,
    typicalHours: i.typicalMinutes === null ? null : h(i.typicalMinutes),
  };
  const basis: ImpactDay['basis'] = i.requiredMinutes === null ? 'none' : i.checkouts === null ? 'past weeks only' : i.guestListCovers ? 'guest list' : 'in-house guests plus an estimate';
  const notes: string[] = [];

  if (!i.employeeScheduled) {
    return { ...base, status: 'no_effect', basis, capacityHours: h(capacityAfter), neededHours: i.requiredMinutes === null ? null : h(i.requiredMinutes), shortHours: 0, roomsAtRisk: 0, alsoShortIfOthersApproved: false, notes: ['Not on the schedule this day, so nothing changes.'] };
  }

  if (i.checkouts !== null) {
    const counts = `${i.checkouts} check-out${i.checkouts === 1 ? '' : 's'} and ${i.stayoverServices ?? 0} stayover service${i.stayoverServices === 1 ? '' : 's'} due (${h(i.guestListMinutes ?? 0)} h)`;
    notes.push(i.guestListCovers ? `Guest list: ${counts}.` : `Guests already in-house: ${counts}. Guests who have not booked yet are estimated from history.`);
  } else notes.push('The guest list does not reach this day yet, so it is checked against past weeks only.');
  if (i.lastSameWeekday) notes.push(`Last ${i.weekday} (${i.lastSameWeekday.date.slice(5)}): ${h(i.lastSameWeekday.minutes)} h of cleaning were completed.`);
  if (i.typicalMinutes !== null) notes.push(`${i.weekday}s have averaged ${h(i.typicalMinutes)} h recently.`);

  if (i.requiredMinutes === null) {
    notes.push('There is no guest list or history to check against, so this cannot be confirmed.');
    return { ...base, status: 'unverified', basis, capacityHours: h(capacityAfter), neededHours: null, shortHours: 0, roomsAtRisk: 0, alsoShortIfOthersApproved: false, notes };
  }

  const slack = capacityAfter - i.requiredMinutes;
  const shortMinutes = Math.max(0, -slack);
  const roomsAtRisk = shortMinutes > 0 ? Math.ceil(shortMinutes / Math.max(1, i.avgMinutesPerRoom)) : 0;
  const util = capacityAfter > 0 ? i.requiredMinutes / capacityAfter : Infinity;
  let status: ImpactStatus = slack < 0 ? 'short' : util >= 0.9 ? 'tight' : 'covered';
  notes.push(`Without them: ${housekeepersAfter} housekeeper${housekeepersAfter === 1 ? '' : 's'}, ${h(capacityAfter)} h of capacity for ${h(i.requiredMinutes)} h of work.`);
  if (status === 'short') notes.push(`About ${h(shortMinutes)} h short, roughly ${roomsAtRisk} room${roomsAtRisk === 1 ? '' : 's'} could go uncleaned.`);
  if (status === 'tight') notes.push('Covered, but with almost no room for a late checkout or a call-out.');

  const alsoShort = i.othersPending > 0 && status !== 'short' && capacityAfter - i.othersPending * i.capacityPerHousekeeper < i.requiredMinutes;
  if (alsoShort) notes.push(`${i.othersPending} other request${i.othersPending === 1 ? ' is' : 's are'} also waiting for this day. Approving all of them would leave it short.`);

  return { ...base, status, basis, capacityHours: h(capacityAfter), neededHours: h(i.requiredMinutes), shortHours: h(shortMinutes), roomsAtRisk, alsoShortIfOthersApproved: alsoShort, notes };
}

export function assessRequest(days: ImpactDay[]): { verdict: ImpactVerdict; summary: string } {
  const affected = days.filter(d => d.status !== 'no_effect');
  if (!affected.length) return { verdict: 'no_effect', summary: 'They are not scheduled on any of these days, so nothing changes.' };
  const short = affected.filter(d => d.status === 'short');
  if (short.length) {
    const rooms = short.reduce((n, d) => n + d.roomsAtRisk, 0);
    return { verdict: 'risk', summary: `Approving this leaves ${short.length} day${short.length === 1 ? '' : 's'} short (${short.map(d => `${d.weekday.slice(0, 3)} ${d.date.slice(5)}`).join(', ')}). About ${rooms} room${rooms === 1 ? '' : 's'} could go uncleaned unless you add a housekeeper.` };
  }
  const unsure = affected.filter(d => d.status === 'unverified' || d.basis !== 'guest list' || d.status === 'tight' || d.alsoShortIfOthersApproved);
  if (unsure.length) {
    const why = [
      affected.some(d => d.status === 'unverified') && 'some days have no data to check against',
      affected.some(d => d.status !== 'unverified' && d.basis === 'in-house guests plus an estimate') && 'the guest list does not reach some days, so later guests are estimated from history',
      affected.some(d => d.basis === 'past weeks only') && 'some days have no guest list at all and were checked against past weeks only',
      affected.some(d => d.status === 'tight') && 'some days would be very tight',
      affected.some(d => d.alsoShortIfOthersApproved) && 'other requests for the same days would push a day short',
    ].filter(Boolean).join('; ');
    return { verdict: 'caution', summary: `Probably fine, but not certain: ${why}.` };
  }
  return { verdict: 'safe', summary: 'Every check-out and every stayover service on the guest list is still covered on these days without them.' };
}
