import { escapeLikePattern } from './escape-like-pattern';

describe('escapeLikePattern', () => {
  it('neutralise les jokers SQL saisis par l’utilisateur', () => {
    expect(escapeLikePattern('100%_\\')).toBe('100\\%\\_\\\\');
  });
});
