import { isConsumedSince } from './single-use-token';

describe('isConsumedSince', () => {
  const iat = 1_000;

  it('ne considère pas consommé un jeton sans événement', () => {
    expect(isConsumedSince(iat, null)).toBe(false);
  });

  it('ne considère pas consommé un jeton si l’événement est antérieur', () => {
    expect(isConsumedSince(iat, new Date(900 * 1000))).toBe(false);
  });

  it('tolère un événement dans la même seconde que l’émission', () => {
    expect(isConsumedSince(iat, new Date(1_000_900))).toBe(false);
  });

  it('considère consommé un jeton si l’événement est postérieur', () => {
    expect(isConsumedSince(iat, new Date(1_001 * 1000))).toBe(true);
  });
});
