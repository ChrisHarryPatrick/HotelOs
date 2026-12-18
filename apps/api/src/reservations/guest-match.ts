import { createHash } from 'crypto';

// Helps a manager decide whether two reservations in the same room are one guest carrying on.
// Nothing here ever decides that on its own: a name, even a rewards number, can match for different people,
// so every result is only a question to put to a person.

const STOP = new Set(['mr', 'mrs', 'ms', 'dr', 'jr', 'sr', 'ii', 'iii', 'the', 'and']);

export function nameWords(name: string): string[] {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z\s,.-]/g, '')
    .split(/[\s,.-]+/)
    .filter(w => w.length > 1 && !STOP.has(w));
}

export function nameKey(name: string): string {
  return [...new Set(nameWords(name))].sort().join(' ');
}

// One-way fingerprint of a Rewards number, so the history can recognise a returning member without storing the number.
export function memberHash(memberNumber: string | null | undefined): string | null {
  const printed = (memberNumber ?? '').trim().toUpperCase();
  if (!/^[0-9]{8,10}[A-Z]$/.test(printed)) return null;
  return createHash('sha256').update(`hotelos-member:${printed}`).digest('hex').slice(0, 32);
}

export type MatchSignal = 'SAME_REWARDS_NUMBER' | 'SAME_NAME' | 'SAME_NAME_WORDS_REORDERED' | 'SHARES_SURNAME_OR_FIRST_NAME' | 'DIFFERENT_REWARDS_NUMBER';
export type MatchLevel = 'STRONG' | 'LIKELY' | 'POSSIBLE';

export interface GuestIdentity {
  guestName: string;
  member: string | null;
}

export interface GuestMatch {
  level: MatchLevel;
  // 0-1, and never 1: it only orders the questions, it is not a verdict
  confidence: number;
  signals: MatchSignal[];
}

export function scoreSameGuest(a: GuestIdentity, b: GuestIdentity): GuestMatch | null {
  const wa = nameWords(a.guestName);
  const wb = nameWords(b.guestName);
  const signals: MatchSignal[] = [];
  const bothMembers = !!a.member && !!b.member;
  const sameMember = bothMembers && a.member === b.member;
  const diffMember = bothMembers && a.member !== b.member;
  const normA = a.guestName.toLowerCase().replace(/[^a-z]/g, '');
  const normB = b.guestName.toLowerCase().replace(/[^a-z]/g, '');
  const sameKey = wa.length > 0 && nameKey(a.guestName) === nameKey(b.guestName);
  const shared = wa.filter(w => w.length > 2 && wb.includes(w));

  if (sameMember) signals.push('SAME_REWARDS_NUMBER');
  if (normA && normA === normB) signals.push('SAME_NAME');
  else if (sameKey) signals.push('SAME_NAME_WORDS_REORDERED');
  else if (shared.length) signals.push('SHARES_SURNAME_OR_FIRST_NAME');
  if (diffMember) signals.push('DIFFERENT_REWARDS_NUMBER');

  const nameMatch = signals.includes('SAME_NAME') || signals.includes('SAME_NAME_WORDS_REORDERED');
  if (sameMember) return { level: 'STRONG', confidence: nameMatch ? 0.95 : 0.85, signals };
  if (nameMatch) return { level: 'LIKELY', confidence: diffMember ? 0.5 : 0.75, signals };
  if (shared.length) return { level: 'POSSIBLE', confidence: diffMember ? 0.2 : 0.4, signals };
  return null;
}

export const SIGNAL_TEXT: Record<MatchSignal, string> = {
  SAME_REWARDS_NUMBER: 'same Rewards number',
  SAME_NAME: 'same name',
  SAME_NAME_WORDS_REORDERED: 'same name written in a different order',
  SHARES_SURNAME_OR_FIRST_NAME: 'shares a first or last name',
  DIFFERENT_REWARDS_NUMBER: 'different Rewards numbers',
};
