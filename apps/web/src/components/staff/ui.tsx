import { cn } from '@/lib/utils';

export const STATUS_STYLE: Record<string, string> = {
  OPEN: 'bg-red-100 text-red-700',
  ASSIGNED: 'bg-blue-100 text-blue-700',
  IN_PROGRESS: 'bg-yellow-100 text-yellow-800',
  RESOLVED: 'bg-amber-100 text-amber-800',
  CLOSED: 'bg-green-100 text-green-700',
  ESCALATED: 'bg-purple-100 text-purple-700',
  PENDING: 'bg-slate-100 text-slate-600',
  COMPLETED: 'bg-green-100 text-green-700',
  CANCELLED: 'bg-slate-100 text-slate-500',
};
export const PRIORITY_STYLE: Record<string, string> = {
  URGENT: 'bg-red-600 text-white',
  HIGH: 'bg-orange-100 text-orange-700',
  NORMAL: 'bg-slate-100 text-slate-600',
  LOW: 'bg-slate-50 text-slate-400',
};

export const TASK_PRIORITY_STYLE: Record<string, string> = {
  URGENT: 'bg-red-600 text-white',
  HIGH: 'bg-orange-600 text-white',
  NORMAL: 'bg-slate-100 text-slate-600',
  LOW: 'bg-emerald-50 text-emerald-700',
};
// Job-type colours, used for the stripe and label on a card, so a checkout never looks like a stayover.
export const TASK_TYPE_STYLE: Record<string, { stripe: string; chip: string }> = {
  CLEANING_CHECKOUT: { stripe: 'border-l-orange-500', chip: 'bg-orange-100 text-orange-800' },
  CLEANING_STAYOVER: { stripe: 'border-l-blue-500', chip: 'bg-blue-100 text-blue-800' },
  CLEANING_PUBLIC_AREA: { stripe: 'border-l-brand-500', chip: 'bg-brand-100 text-brand-800' },
  CLEANING_DEEP: { stripe: 'border-l-purple-500', chip: 'bg-purple-100 text-purple-800' },
  CLEANING_LIGHT: { stripe: 'border-l-blue-300', chip: 'bg-blue-50 text-blue-700' },
};
export const DEFAULT_TYPE_STYLE = { stripe: 'border-l-slate-300', chip: 'bg-slate-100 text-slate-600' };

export function Pill({ children, className }: { children: React.ReactNode; className?: string }) {
  return <span className={cn('inline-block rounded-md px-1.5 py-0.5 text-xs font-semibold', className)}>{children}</span>;
}

// Wording for a work order's status. Finished work is not "done" until the manager approves it.
export const statusText = (s: string) =>
  s === 'RESOLVED' ? 'Done, awaiting approval' : s === 'CLOSED' ? 'Approved' : label(s);

export const label = (s: string) => s.replace(/_/g, ' ').toLowerCase().replace(/^\w/, c => c.toUpperCase());

export { Loading, Empty, ErrorBox } from '@/components/ui/states';

export function timeOf(iso?: string | null) {
  return iso ? new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : '';
}
export function dayLabel(day: string, opts: Intl.DateTimeFormatOptions = { weekday: 'long', month: 'long', day: 'numeric' }) {
  return new Date(day + 'T12:00:00').toLocaleDateString('en-US', opts);
}
export function dateTimeOf(iso: string) {
  return new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}
