import { areaCodeFrom } from './areas.service';

describe('areaCodeFrom', () => {
  it('makes a readable code from the name', () => {
    expect(areaCodeFrom('Pool Deck')).toBe('POOL-DECK');
    expect(areaCodeFrom('  Lobby & Café ')).toBe('LOBBY-CAF');
    expect(areaCodeFrom('2nd-floor hallway!!')).toBe('2ND-FLOOR-HALLWAY');
  });
  it('never returns an empty code', () => expect(areaCodeFrom('???')).toBe('AREA'));
  it('keeps codes short', () => expect(areaCodeFrom('x'.repeat(80)).length).toBe(30));
});
