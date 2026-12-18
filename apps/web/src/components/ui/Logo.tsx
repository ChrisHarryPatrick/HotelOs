import { cn } from '@/lib/utils';

export function Logo({ className, tone = 'light' }: { className?: string; tone?: 'light' | 'dark' }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <span className="grid h-7 w-7 flex-shrink-0 grid-cols-2 gap-[3px] rounded-lg bg-slate-900 p-[6px] ring-1 ring-white/15" aria-hidden>
        <span className="rounded-[2px] bg-brand-300" />
        <span className="rounded-[2px] bg-white/35" />
        <span className="rounded-[2px] bg-white/35" />
        <span className="rounded-[2px] bg-orange-400" />
      </span>
      <span className={cn('font-display text-lg font-bold tracking-tight', tone === 'dark' ? 'text-white' : 'text-slate-900')}>HotelOS</span>
    </span>
  );
}
