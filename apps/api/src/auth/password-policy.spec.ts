import { generateTemporaryPassword, passwordProblem } from './password-policy';

describe('passwordProblem', () => {
  it('accepts a decent password', () => expect(passwordProblem('towels-and-sheets-42')).toBeNull());
  it('rejects short, letter-only and number-only passwords', () => {
    expect(passwordProblem('abc123')).toMatch(/10/);
    expect(passwordProblem('abcdefghijkl')).toMatch(/number/);
    expect(passwordProblem('123456789012')).toMatch(/letter/);
  });
  it('rejects the email address and the current password', () => {
    expect(passwordProblem('Liz.Smith1@mail.com', { email: 'liz.smith1@mail.com' })).toMatch(/email/);
    expect(passwordProblem('samePassword12', { current: 'samePassword12' })).toMatch(/different/);
  });
});

describe('generateTemporaryPassword', () => {
  it('always passes the password rules and avoids look-alike characters', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 300; i++) {
      const p = generateTemporaryPassword();
      expect(p).toHaveLength(12);
      expect(passwordProblem(p)).toBeNull();
      expect(p).not.toMatch(/[01OlI]/);
      seen.add(p);
    }
    expect(seen.size).toBe(300);
  });
});
