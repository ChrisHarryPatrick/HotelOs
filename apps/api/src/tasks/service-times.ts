// Room cleaning times. A check-out or stayover takes a different time depending on the bed setup, whether the room has a
// jacuzzi, and (for stayovers) what the guest chooses when the housekeeper arrives. Every number here is a property
// setting; these are only the starting values.
export interface TimingSettings {
  checkoutKing: number;
  checkoutDouble: number;
  checkoutUnknown: number;
  stayoverKing: number;
  stayoverDouble: number;
  stayoverUnknown: number;
  completeKing: number;
  completeDouble: number;
  completeUnknown: number;
  // guest chose trash / towels / tidy only
  partial: number;
  refused: number;
  jacuzziCheckout: number;
  jacuzziStayoverEstimate: number;
  jacuzziStayoverComplete: number;
  jacuzziStayoverPartial: number;
  floorPenalty: number;
  restBreaks: boolean;
  restBreakMinutes: number;
}

export const DEFAULT_TIMING: TimingSettings = {
  checkoutKing: 30,
  checkoutDouble: 35,
  checkoutUnknown: 33,
  stayoverKing: 18,
  stayoverDouble: 23,
  stayoverUnknown: 20,
  completeKing: 25,
  completeDouble: 35,
  completeUnknown: 30,
  partial: 12,
  refused: 2,
  jacuzziCheckout: 15,
  jacuzziStayoverEstimate: 5,
  jacuzziStayoverComplete: 15,
  jacuzziStayoverPartial: 0,
  floorPenalty: 5,
  restBreaks: false,
  restBreakMinutes: 30,
};

export const TIMING_LIMITS: Record<Exclude<keyof TimingSettings, 'restBreaks'>, [number, number, string]> = {
  checkoutKing: [5, 120, 'Check-out, 1 king bed'],
  checkoutDouble: [5, 120, 'Check-out, 2 beds'],
  checkoutUnknown: [5, 120, 'Check-out, bed type not known'],
  stayoverKing: [2, 90, 'Stayover estimate, 1 king bed'],
  stayoverDouble: [2, 90, 'Stayover estimate, 2 beds'],
  stayoverUnknown: [2, 90, 'Stayover estimate, bed type not known'],
  completeKing: [2, 90, 'Complete service, 1 king bed'],
  completeDouble: [2, 90, 'Complete service, 2 beds'],
  completeUnknown: [2, 90, 'Complete service, bed type not known'],
  partial: [1, 60, 'Partial service'],
  refused: [0, 30, 'Refused or Do Not Disturb'],
  jacuzziCheckout: [0, 60, 'Jacuzzi extra on a check-out'],
  jacuzziStayoverEstimate: [0, 60, 'Jacuzzi extra on an unconfirmed stayover'],
  jacuzziStayoverComplete: [0, 60, 'Jacuzzi extra on a complete stayover'],
  jacuzziStayoverPartial: [0, 60, 'Jacuzzi extra on a partial stayover'],
  floorPenalty: [0, 30, 'Extra minutes per additional floor'],
  restBreakMinutes: [0, 120, 'Paid rest break minutes'],
};

export type BedKind = 'KING' | 'DOUBLE' | 'UNKNOWN';

export const ROOM_FEATURES = ['JACUZZI', 'KITCHENETTE', 'PET_FRIENDLY', 'ACCESSIBLE', 'DELUXE'] as const;
export type RoomFeature = (typeof ROOM_FEATURES)[number];

export function bedKindOf(...texts: (string | null | undefined)[]): BedKind {
  const text = texts.filter(Boolean).join(' ').toLowerCase();
  if (!text) return 'UNKNOWN';
  if (/\b(2|3|two|three)\s*(queen|bed|double|full|twin)/.test(text) || /\b(double|queens|twin)\b/.test(text)) return 'DOUBLE';
  if (/\bking\b/.test(text) || /\b(1|one)\s*(bed|queen|double)\b/.test(text) || /\bsingle\b/.test(text)) return 'KING';
  return 'UNKNOWN';
}

export const JACUZZI_WORDS = /jacuzzi|whirlpool|hot\s*tub/i;

export interface RoomFacts {
  bed: BedKind;
  jacuzzi: boolean;
  floor: number | null;
}

export type ServiceLevel = 'COMPLETE' | 'PARTIAL' | 'REFUSED';

// What a recorded stayover service means for the time budget. "Other" tells us nothing, so it stays on the estimate.
export function levelOfService(serviceProvided: string | null | undefined): ServiceLevel | null {
  if (serviceProvided === 'FULL_SERVICE') return 'COMPLETE';
  if (serviceProvided === 'TOWELS_ONLY' || serviceProvided === 'SHEETS_ONLY') return 'PARTIAL';
  return null;
}

const pick = (bed: BedKind, king: number, double: number, unknown: number) => (bed === 'KING' ? king : bed === 'DOUBLE' ? double : unknown);

export function checkoutMinutes(room: RoomFacts, t: TimingSettings): number {
  return pick(room.bed, t.checkoutKing, t.checkoutDouble, t.checkoutUnknown) + (room.jacuzzi ? t.jacuzziCheckout : 0);
}

export function stayoverEstimate(room: RoomFacts, t: TimingSettings): number {
  return pick(room.bed, t.stayoverKing, t.stayoverDouble, t.stayoverUnknown) + (room.jacuzzi ? t.jacuzziStayoverEstimate : 0);
}

// Time once the guest's choice is known. A refused / Do Not Disturb room is only a door check, jacuzzi or not.
export function stayoverActual(room: RoomFacts, level: ServiceLevel, t: TimingSettings): number {
  if (level === 'REFUSED') return t.refused;
  if (level === 'PARTIAL') return t.partial + (room.jacuzzi ? t.jacuzziStayoverPartial : 0);
  return pick(room.bed, t.completeKing, t.completeDouble, t.completeUnknown) + (room.jacuzzi ? t.jacuzziStayoverComplete : 0);
}

export function floorPenaltyMinutes(floors: number, t: TimingSettings): number {
  return Math.max(0, floors - 1) * t.floorPenalty;
}

export function activeMinutes(shiftMinutes: number, allowanceMinutes: number, t: Pick<TimingSettings, 'restBreaks' | 'restBreakMinutes'>): number {
  return Math.max(0, shiftMinutes - allowanceMinutes - (t.restBreaks ? t.restBreakMinutes : 0));
}

export interface LiveTask {
  id: string;
  type: string;
  status: string;
  estimatedMinutes: number | null;
  serviceProvided: string | null;
  // the job was set aside because the guest refused or had Do Not Disturb up
  refused: boolean;
  facts: RoomFacts | null;
}

// Minutes a job counts for right now. Open jobs use their estimate; a stayover whose guest has chosen (or refused)
// counts what that choice takes, so the time freed by partial services and refusals shows up as spare capacity.
export function liveMinutes(t: LiveTask, timing: TimingSettings): number {
  if (t.type === 'CLEANING_STAYOVER' && t.facts) {
    if (t.refused) return stayoverActual(t.facts, 'REFUSED', timing);
    if (t.status === 'COMPLETED') {
      const level = levelOfService(t.serviceProvided);
      if (level) return stayoverActual(t.facts, level, timing);
    }
  }
  if (t.status === 'CANCELLED') return 0;
  return t.estimatedMinutes ?? 0;
}
