'use client';
import { useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { OfflineStatus } from '@/components/staff/Offline';
import { useOnline } from '@/lib/connection';
import { useOutbox } from '@/lib/outbox';
import { applyToDay, applyToJobs } from '@/lib/pending';
import { LIVE_QUERY } from '@/lib/live';
import { api } from '@/lib/api';
import { CalendarDays, CalendarOff, CheckCircle2, PlusCircle, ClipboardList, History, KeyRound, MessageSquare, LogOut, Wrench, AlertTriangle } from 'lucide-react';
import { useSession } from '@/lib/session';
import { useAuthStore } from '@/store/auth';
import { areaOf, otherTeamRedirect } from '@/lib/roles';
import { cn } from '@/lib/utils';
import { Loading } from '@/components/ui/states';
import { useMyMessages } from '@/lib/messages';
import { ImportantNotice } from '@/components/messages/ImportantNotice';

const HOUSEKEEPER_TABS = [
  { href: '/my-day', label: 'Today', icon: ClipboardList },
  { href: '/my-messages', label: 'Messages', icon: MessageSquare },
  { href: '/my-schedule', label: 'Schedule', icon: CalendarDays },
  { href: '/my-history', label: 'History', icon: History },
  { href: '/my-issues', label: 'Issues', icon: AlertTriangle },
  { href: '/my-leave', label: 'Time off', icon: CalendarOff },
];
const MAINTENANCE_TABS = [
  { href: '/my-work', label: 'To do', icon: Wrench },
  { href: '/my-messages', label: 'Messages', icon: MessageSquare },
  { href: '/my-work?done=1', label: 'Finished', icon: CheckCircle2 },
  { href: '/my-work/new', label: 'New', icon: PlusCircle },
  { href: '/my-schedule', label: 'Schedule', icon: CalendarDays },
  { href: '/my-leave', label: 'Time off', icon: CalendarOff },
];

export default function StaffLayout({ children }: { children: React.ReactNode }) {
  const { ready, user } = useSession('staff');
  const pathname = usePathname();
  const router = useRouter();
  const logout = useAuthStore(s => s.logout);
  const qc = useQueryClient();
  const online = useOnline();
  const unsent = useOutbox();

  // Opening another page needs the connection, and trying would replace this one with a browser error
  const keepPage = (e: React.MouseEvent) => {
    if (online) return;
    const link = (e.target as HTMLElement).closest('a[href]');
    if (!link) return;
    e.preventDefault();
    toast.info('Other pages need the connection. This one keeps working.');
  };
  const signOut = () => {
    if (!online) { toast.info('Sign out when you are back on the wifi.'); return; }
    if (unsent.some(i => !i.error) && !window.confirm('Some of your work has not been sent yet. It stays on this phone and is sent when you sign in again. Sign out?')) return;
    logout();
    qc.clear(); // the next person on this phone must not see this one's work
    router.replace('/login');
  };

  // Same requests (and cache entries) the pages use, so the badges cost nothing extra
  const isMaint = user ? areaOf(user.role) === 'maintenance' : false;
  const pid = user?.propertyId;
  const day = useQuery({
    queryKey: ['hk-day', pid, undefined],
    queryFn: () => api.get(`/properties/${pid}/my/housekeeping/day`).then(r => r.data),
    enabled: !!pid && !!user && !isMaint, ...LIVE_QUERY,
  });
  const jobs = useQuery({
    queryKey: ['tech-jobs', pid, false],
    queryFn: () => api.get(`/properties/${pid}/my/maintenance/jobs`, { params: { scope: 'active' } }).then(r => r.data),
    enabled: !!pid && !!user && isMaint, ...LIVE_QUERY,
  });
  const unreadMessages = useMyMessages().data?.unread ?? 0;
  const shownDay = applyToDay(day.data, unsent);
  const shownJobs = applyToJobs(jobs.data, unsent, false);
  const badge: Record<string, number> = {
    '/my-messages': unreadMessages,
    '/my-day': shownDay?.summary ? Math.max(0, shownDay.summary.total - shownDay.summary.done) : 0,
    '/my-work': Array.isArray(shownJobs) ? shownJobs.length : 0,
  };

  const elsewhere = ready && user ? otherTeamRedirect(user.role, pathname) : null;
  useEffect(() => { if (elsewhere) router.replace(elsewhere); }, [elsewhere, router]);

  if (!ready || !user || elsewhere) {
    return <div className="mx-auto max-w-xl p-4"><Loading rows={4} /></div>;
  }
  const tabs = areaOf(user.role) === 'maintenance' ? MAINTENANCE_TABS : HOUSEKEEPER_TABS;

  return (
    <div className="mx-auto flex min-h-screen max-w-xl flex-col bg-canvas" onClickCapture={keepPage}>
      <header className="sticky top-0 z-20 flex items-center gap-3 bg-slate-900 px-4 py-2.5 text-white">
        <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-brand-600 text-xs font-bold">{user.firstName?.[0]}{user.lastName?.[0]}</div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold">{user.firstName} {user.lastName}</div>
          <div className="truncate text-xs text-white/55">{user.property?.name ?? user.organization?.name}</div>
        </div>
        <Link href="/change-password" className="rounded-lg p-2 text-white/70 active:bg-white/10" aria-label="Change password"><KeyRound className="h-5 w-5" /></Link>
        <button onClick={signOut} className="rounded-lg p-2 text-white/70 active:bg-white/10" aria-label="Sign out"><LogOut className="h-5 w-5" /></button>
      </header>
      <main className="flex-1 space-y-3 px-4 pb-28 pt-4"><OfflineStatus /><ImportantNotice /><div>{children}</div></main>
      <nav className="fixed inset-x-0 bottom-0 z-20 mx-auto flex max-w-xl border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)]">
        {tabs.map(t => {
          const base = t.href.split('?')[0];
          const done = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('done') === '1';
          const active = base === '/my-work' && pathname !== '/my-work' ? false : base === '/my-work' ? pathname === '/my-work' && (t.href.includes('done') ? done : !done) : pathname.startsWith(base);
          return (
            <Link key={t.href} href={t.href} aria-current={active ? 'page' : undefined}
              className={cn('relative flex min-h-[3.5rem] flex-1 flex-col items-center justify-center gap-1 text-[11px] font-semibold', active ? 'text-slate-900 before:absolute before:inset-x-4 before:top-0 before:h-[3px] before:rounded-b before:bg-brand-600' : 'text-slate-400 active:text-slate-700')}>
              <span className="relative">
                <t.icon className="h-5 w-5" />
                {!t.href.includes('?') && badge[base] > 0 && (
                  <span className="absolute -right-2.5 -top-1.5 min-w-[1.1rem] rounded-full bg-brand-600 px-1 text-center text-[10px] font-bold leading-4 text-white">{badge[base]}</span>
                )}
              </span>
              {t.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
