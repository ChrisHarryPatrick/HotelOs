import { randomInt } from 'crypto';

export function passwordProblem(password: string, context: { email?: string; current?: string } = {}): string | null {
  if (password.length < 10) return 'Use at least 10 characters.';
  if (password.length > 100) return 'Use at most 100 characters.';
  if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) return 'Include at least one letter and one number.';
  if (context.email && password.toLowerCase() === context.email.toLowerCase()) return 'The password cannot be your email address.';
  if (context.current && password === context.current) return 'Choose a password different from the current one.';
  return null;
}

// no 0/O, 1/l/I so a temporary password can be read out or typed from paper without mistakes
const TEMP_ALPHABET = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';

// Random one-time password handed to a new staff member; they must replace it at first sign-in.
export function generateTemporaryPassword(length = 12): string {
  let out = '';
  for (let i = 0; i < length; i++) out += TEMP_ALPHABET[randomInt(TEMP_ALPHABET.length)];
  // guarantee a letter and a digit so it always passes passwordProblem
  return /[0-9]/.test(out) && /[a-zA-Z]/.test(out) ? out : generateTemporaryPassword(length);
}
