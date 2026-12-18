import { factsOf } from './room-timing.service';

const room = (type: { name: string; description: string | null; bedConfiguration: string | null; features?: string[] } | null, extra: Partial<{ name: string | null; hasJacuzzi: boolean }> = {}) =>
  factsOf({ name: null, hasJacuzzi: false, floor: { number: 1 }, roomType: type, ...extra });

describe('room facts from the room type', () => {
  it('goes by the bed setup the manager recorded, even when the old description says otherwise', () => {
    expect(room({ name: 'Pet Friendly Double Queen', description: '1 Bed Standard', bedConfiguration: '2 Queen', features: ['PET_FRIENDLY'] }).bed).toBe('DOUBLE');
    expect(room({ name: 'Pet Friendly King', description: '2 Beds Standard', bedConfiguration: '1 King', features: ['PET_FRIENDLY'] }).bed).toBe('KING');
  });
  it('reads the description only when no bed setup is recorded', () => {
    expect(room({ name: 'King', description: '1 King Bed', bedConfiguration: null }).bed).toBe('KING');
    expect(room({ name: 'Junior Suite', description: 'Junior Suite', bedConfiguration: null }).bed).toBe('UNKNOWN');
    expect(room(null).bed).toBe('UNKNOWN');
  });
  it('three queens are a two-bed room', () => expect(room({ name: 'Triple Queen Suite', description: '3 queen beds', bedConfiguration: '3 Queen' }).bed).toBe('DOUBLE'));
  it('a jacuzzi comes from the room type, the room flag, or the words', () => {
    expect(room({ name: 'King Jacuzzi Suite', description: '1 king bed', bedConfiguration: '1 King', features: ['JACUZZI'] }).jacuzzi).toBe(true);
    expect(room({ name: 'King', description: '1 king bed', bedConfiguration: '1 King', features: [] }, { hasJacuzzi: true }).jacuzzi).toBe(true);
    expect(room({ name: 'King', description: 'King with hot tub', bedConfiguration: '1 King' }).jacuzzi).toBe(true);
  });
  it('a kitchenette, pet friendly or accessible room is not a jacuzzi room', () => {
    for (const f of ['KITCHENETTE', 'PET_FRIENDLY', 'ACCESSIBLE', 'DELUXE']) expect(room({ name: 'X', description: 'x', bedConfiguration: '1 King', features: [f] }).jacuzzi).toBe(false);
  });
});
