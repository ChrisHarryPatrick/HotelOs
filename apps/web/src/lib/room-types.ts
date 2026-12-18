import { Accessibility, Bath, CookingPot, PawPrint, Star, type LucideIcon } from 'lucide-react';

export const FEATURES: { code: string; label: string; icon: LucideIcon }[] = [
  { code: 'JACUZZI', label: 'Jacuzzi', icon: Bath },
  { code: 'KITCHENETTE', label: 'Kitchenette', icon: CookingPot },
  { code: 'PET_FRIENDLY', label: 'Pet friendly', icon: PawPrint },
  { code: 'ACCESSIBLE', label: 'Accessible', icon: Accessibility },
  { code: 'DELUXE', label: 'Deluxe', icon: Star },
];
export const featureOf = (code: string) => FEATURES.find(f => f.code === code);

export const BED_CHOICES = ['1 King', '2 Queen', '3 Queen'] as const;

export function bedShort(bed?: string | null): string | null {
  const m = /^(\d)\s+(king|queen|double|full|twin)/i.exec(bed ?? '');
  if (!m) return null;
  return m[2].toLowerCase() === 'king' && m[1] === '1' ? 'K' : `${m[1]}${m[2][0].toUpperCase()}`;
}

export function featuresOfRoom(room: { hasJacuzzi?: boolean; roomType?: { features?: string[] } | null }): string[] {
  const set = new Set(room.roomType?.features ?? []);
  if (room.hasJacuzzi) set.add('JACUZZI');
  return FEATURES.map(f => f.code).filter(c => set.has(c));
}
