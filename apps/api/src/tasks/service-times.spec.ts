import { DEFAULT_TIMING, RoomFacts, activeMinutes, bedKindOf, checkoutMinutes, floorPenaltyMinutes, levelOfService, liveMinutes, stayoverActual, stayoverEstimate } from './service-times';

const king: RoomFacts = { bed: 'KING', jacuzzi: false, floor: 1 };
const dbl: RoomFacts = { bed: 'DOUBLE', jacuzzi: false, floor: 1 };
const unk: RoomFacts = { bed: 'UNKNOWN', jacuzzi: false, floor: 1 };
const tub = (r: RoomFacts): RoomFacts => ({ ...r, jacuzzi: true });
const T = DEFAULT_TIMING;

describe('bedKindOf', () => {
  it('reads the hotel room types', () => {
    expect(bedKindOf(null, '1 King Bed', 'King')).toBe('KING');
    expect(bedKindOf(null, '2 Queen Beds', 'Double Queen')).toBe('DOUBLE');
    expect(bedKindOf(null, 'Suite with 2 Queen Beds', 'Suite Double Queen')).toBe('DOUBLE');
    expect(bedKindOf(null, 'Deluxe Suite with King', 'Suite King Deluxe')).toBe('KING');
    expect(bedKindOf(null, '1 Bed Standard', 'Standard Single')).toBe('KING');
    expect(bedKindOf(null, '2 Beds Standard', 'Standard Double')).toBe('DOUBLE');
  });
  it('does not guess when the bed is not stated', () => {
    expect(bedKindOf(null, 'Junior Suite', 'Junior Suite')).toBe('UNKNOWN');
    expect(bedKindOf(null, null, undefined)).toBe('UNKNOWN');
  });
});

describe('check-out times', () => {
  it('30 for a king, 35 for two beds, 33 when the bed is unknown', () => {
    expect(checkoutMinutes(king, T)).toBe(30);
    expect(checkoutMinutes(dbl, T)).toBe(35);
    expect(checkoutMinutes(unk, T)).toBe(33);
  });
  it('a jacuzzi room adds 15', () => {
    expect(checkoutMinutes(tub(king), T)).toBe(45);
    expect(checkoutMinutes(tub(dbl), T)).toBe(50);
  });
});

describe('stayover times', () => {
  it('morning estimate: 18 king, 23 double, 20 unknown, +5 for a jacuzzi', () => {
    expect(stayoverEstimate(king, T)).toBe(18);
    expect(stayoverEstimate(dbl, T)).toBe(23);
    expect(stayoverEstimate(unk, T)).toBe(20);
    expect(stayoverEstimate(tub(king), T)).toBe(23);
  });
  it('complete service: 25 king, 35 double; a jacuzzi adds 15', () => {
    expect(stayoverActual(king, 'COMPLETE', T)).toBe(25);
    expect(stayoverActual(dbl, 'COMPLETE', T)).toBe(35);
    expect(stayoverActual(tub(king), 'COMPLETE', T)).toBe(40);
  });
  it('partial is 12 and adds nothing for a jacuzzi', () => {
    expect(stayoverActual(king, 'PARTIAL', T)).toBe(12);
    expect(stayoverActual(tub(dbl), 'PARTIAL', T)).toBe(12);
  });
  it('refused or Do Not Disturb is a 2 minute door check, jacuzzi or not', () => {
    expect(stayoverActual(tub(dbl), 'REFUSED', T)).toBe(2);
  });
  it('maps what the housekeeper recorded to a service level', () => {
    expect(levelOfService('FULL_SERVICE')).toBe('COMPLETE');
    expect(levelOfService('TOWELS_ONLY')).toBe('PARTIAL');
    expect(levelOfService('SHEETS_ONLY')).toBe('PARTIAL');
    expect(levelOfService('OTHER')).toBeNull();
    expect(levelOfService(null)).toBeNull();
  });
});

describe('shift budget', () => {
  it('480 paid minutes minus 60 overhead leaves 420; paid rest breaks make it 390', () => {
    expect(activeMinutes(480, 60, T)).toBe(420);
    expect(activeMinutes(480, 60, { ...T, restBreaks: true })).toBe(390);
  });
  it('charges 5 minutes for each additional floor', () => {
    expect(floorPenaltyMinutes(1, T)).toBe(0);
    expect(floorPenaltyMinutes(2, T)).toBe(5);
    expect(floorPenaltyMinutes(3, T)).toBe(10);
    expect(floorPenaltyMinutes(0, T)).toBe(0);
  });
});

describe('live minutes', () => {
  const job = (over: Partial<Parameters<typeof liveMinutes>[0]>) => ({ id: 'a', type: 'CLEANING_STAYOVER', status: 'ASSIGNED', estimatedMinutes: 18, serviceProvided: null, refused: false, facts: king, ...over });
  it('an open stayover keeps its morning estimate', () => expect(liveMinutes(job({}), T)).toBe(18));
  it('a finished partial service counts 12, freeing 6 minutes', () => expect(liveMinutes(job({ status: 'COMPLETED', serviceProvided: 'TOWELS_ONLY' }), T)).toBe(12));
  it('a finished full service on a king counts 25, using 7 more than estimated', () => expect(liveMinutes(job({ status: 'COMPLETED', serviceProvided: 'FULL_SERVICE' }), T)).toBe(25));
  it('"Other" does not change the estimate', () => expect(liveMinutes(job({ status: 'COMPLETED', serviceProvided: 'OTHER' }), T)).toBe(18));
  it('a refused stayover counts the door check even though it was cancelled', () => expect(liveMinutes(job({ status: 'CANCELLED', refused: true }), T)).toBe(2));
  it('another cancelled job counts nothing', () => expect(liveMinutes(job({ status: 'CANCELLED' }), T)).toBe(0));
  it('a check-out keeps its estimate', () => expect(liveMinutes(job({ type: 'CLEANING_CHECKOUT', estimatedMinutes: 30 }), T)).toBe(30));
});

describe('three beds', () => {
  it('three queens use the two-bed times, the largest the table has', () => {
    expect(bedKindOf('3 Queen')).toBe('DOUBLE');
    expect(bedKindOf('1 King')).toBe('KING');
    expect(bedKindOf('2 Queen')).toBe('DOUBLE');
  });
});
