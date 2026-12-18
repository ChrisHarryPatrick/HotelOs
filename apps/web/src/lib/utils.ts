import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const ROOM_STATUS_LABELS: Record<string, string> = {
  OCCUPIED_CLEAN: 'Occupied – Clean',
  OCCUPIED_SERVICE_REQUIRED: 'Service Required',
  OCCUPIED_CLEANING_IN_PROGRESS: 'Cleaning (Occupied)',
  CHECKOUT_PENDING: 'Checkout',
  DIRTY_VACANT: 'Dirty Vacant',
  CLEANING_IN_PROGRESS: 'Cleaning',
  CLEAN_AWAITING_INSPECTION: 'Awaiting Inspection',
  INSPECTED_READY: 'Ready',
  OUT_OF_SERVICE: 'Off sale',
  OUT_OF_ORDER: 'Out of Order',
  DO_NOT_DISTURB: 'Do Not Disturb',
  MAINTENANCE_REQUIRED: 'Maintenance',
  CLEAN_VACANT: 'Clean Vacant',
};

export const ROOM_STATE: Record<string, { short: string; tile: string; dot: string }> = {
  CHECKOUT_PENDING:              { short: 'Check-out', tile: 'bg-orange-100 text-orange-800 border-orange-300', dot: 'bg-orange-500' },
  DIRTY_VACANT:                  { short: 'Dirty',     tile: 'bg-red-100 text-red-800 border-red-300',          dot: 'bg-red-500' },
  CLEANING_IN_PROGRESS:          { short: 'Cleaning',  tile: 'bg-amber-100 text-amber-800 border-amber-400',    dot: 'bg-amber-400' },
  OCCUPIED_CLEANING_IN_PROGRESS: { short: 'Cleaning',  tile: 'bg-amber-100 text-amber-800 border-amber-400',    dot: 'bg-amber-400' },
  OCCUPIED_SERVICE_REQUIRED:     { short: 'Stayover',  tile: 'bg-blue-100 text-blue-800 border-blue-300',       dot: 'bg-blue-500' },
  CLEAN_AWAITING_INSPECTION:     { short: 'Inspect',   tile: 'bg-white text-blue-800 border-blue-400 border-dashed', dot: 'bg-blue-300' },
  INSPECTED_READY:               { short: 'Ready',     tile: 'bg-green-600 text-white border-green-700',        dot: 'bg-green-600' },
  CLEAN_VACANT:                  { short: 'Clean',     tile: 'bg-green-100 text-green-800 border-green-300',    dot: 'bg-green-300' },
  OCCUPIED_CLEAN:                { short: 'Occupied',  tile: 'bg-white text-slate-600 border-line',             dot: 'bg-slate-300' },
  DO_NOT_DISTURB:                { short: 'DND',       tile: 'bg-slate-100 text-slate-700 border-slate-300',    dot: 'bg-slate-500' },
  MAINTENANCE_REQUIRED:          { short: 'Repair',    tile: 'bg-red-50 text-red-700 border-red-400 border-dashed', dot: 'bg-red-300' },
  OUT_OF_SERVICE:                { short: 'Off sale',  tile: 'bg-slate-200 text-slate-600 border-slate-300',    dot: 'bg-slate-400' },
  OUT_OF_ORDER:                  { short: 'OOO',       tile: 'bg-fuchsia-700 text-white border-fuchsia-900',    dot: 'bg-fuchsia-700' },
};

export const ROOM_STATUS_COLORS: Record<string, string> = Object.fromEntries(Object.entries(ROOM_STATE).map(([k, v]) => [k, v.tile]));

export const TASK_TYPE_LABELS: Record<string, string> = {
  CLEANING_CHECKOUT: 'Checkout Clean',
  CLEANING_STAYOVER: 'Stayover Service',
  CLEANING_DEEP: 'Deep Clean',
  CLEANING_LIGHT: 'Light Clean',
  CLEANING_SPECIAL: 'Special Clean',
  CLEANING_PUBLIC_AREA: 'Public Area',
  INSPECTION: 'Inspection',
  MAINTENANCE: 'Maintenance',
  SUPPLY_DELIVERY: 'Supply Delivery',
  OTHER: 'Other',
};

export const TASK_STATUS_COLORS: Record<string, string> = {
  PENDING: 'bg-slate-100 text-slate-700',
  ASSIGNED: 'bg-blue-100 text-blue-700',
  IN_PROGRESS: 'bg-yellow-100 text-yellow-800',
  PAUSED: 'bg-orange-100 text-orange-700',
  COMPLETED: 'bg-green-100 text-green-700',
  CANCELLED: 'bg-gray-100 text-gray-500',
  FAILED_INSPECTION: 'bg-red-100 text-red-700',
};

export const PRIORITY_COLORS: Record<string, string> = {
  URGENT: 'text-red-600',
  HIGH: 'text-orange-500',
  NORMAL: 'text-slate-600',
  LOW: 'text-slate-400',
};

export function formatTime(date: string | Date | null) {
  if (!date) return '—';
  return new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(date));
}

export function formatDate(date: string | Date | null) {
  if (!date) return '—';
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(date));
}

export function timeAgo(iso?: string | null): string {
  if (!iso) return 'never';
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  if (mins < 24 * 60) return `${Math.round(mins / 60)} h ago`;
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
