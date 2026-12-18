'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/store/auth';
import { LogOut, Search } from 'lucide-react';
import { useNotifications } from '@/lib/notifications';
import { canMessage, useContacts } from '@/lib/messages';
import { Logo } from '@/components/ui/Logo';
import { NAV_GROUPS } from './nav';
import { OPEN_SEARCH } from './CommandMenu';

export function Sidebar({ propertyId, open = false, onClose }: { propertyId?: string; open?: boolean; onClose?: () => void }) {
  const pathname = usePathname();
  const { user, logout } = useAuthStore();
  const basePath = propertyId ? `/properties/${propertyId}` : '';

  const { data: notes } = useNotifications();
  const unread = useContacts().data?.unread ?? 0;
  const badges: Record<string, { total: number; unseen: number; overdue: number }> = {
    '/time-off': notes?.counts.timeOff ?? { total: 0, unseen: 0, overdue: 0 },
    '/maintenance': notes?.counts.maintenance ?? { total: 0, unseen: 0, overdue: 0 },
    '/messages': { total: unread, unseen: unread, overdue: 0 },
  };

  return (
    <>
    {open && <div className="fixed inset-0 z-30 bg-black/40 lg:hidden" onClick={onClose} aria-hidden />}
    <aside className={cn('fixed left-0 top-0 z-40 flex h-screen w-60 flex-col bg-slate-900 text-white transition-transform duration-200 lg:translate-x-0', open ? 'translate-x-0' : '-translate-x-full')}>
      <div className="px-4 pb-3 pt-4">
        <Logo tone="dark" />
        <div className="mt-2 truncate text-xs text-white/50">{user?.property?.name ?? user?.organization?.name}</div>
      </div>

      <div className="px-3 pb-2">
        <button onClick={() => window.dispatchEvent(new Event(OPEN_SEARCH))}
          className="flex w-full items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-left text-xs text-white/60 hover:bg-white/10 hover:text-white">
          <Search className="h-3.5 w-3.5" /><span className="flex-1">Find a room or page</span>
          <span className="num rounded border border-white/15 px-1 text-[10px]">⌘K</span>
        </button>
      </div>

      <nav className="scrollbar-hide flex-1 overflow-y-auto px-3 pb-3">
        {NAV_GROUPS.map(group => (
          <div key={group.title} className="mt-3 first:mt-1">
            <div className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-white/35">{group.title}</div>
            {group.items.filter(i => i.href !== '/messages' || canMessage(user?.role)).map(item => {
              const href = basePath + item.href;
              const active = pathname === href || (item.href !== '/dashboard' && pathname.startsWith(href));
              const b = badges[item.href];
              const title = b?.total ? [`${b.total} waiting`, b.unseen && `${b.unseen} new`, b.overdue && `${b.overdue} overdue`].filter(Boolean).join(' · ') : '';
              return (
                <Link key={item.href} href={href} onClick={onClose} aria-current={active ? 'page' : undefined}
                  className={cn('relative flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13px] font-medium transition-colors',
                    active ? 'bg-white/10 text-white before:absolute before:-left-3 before:top-1.5 before:h-5 before:w-[3px] before:rounded-r before:bg-brand-300' : 'text-white/65 hover:bg-white/5 hover:text-white')}>
                  <item.icon className="h-4 w-4 flex-shrink-0" />
                  <span className="flex-1 truncate">{item.label}</span>
                  {title && (
                    <span title={title} aria-label={title}
                      className={cn('num min-w-[1.25rem] rounded px-1 text-center text-[11px] font-semibold leading-[18px] text-white', b.overdue ? 'bg-red-500' : 'bg-amber-600', b.unseen > 0 && 'ring-2 ring-white/50')}>
                      {b.total}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="border-t border-white/10 p-3">
        <div className="flex items-center gap-2.5 px-1">
          <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-brand-600 text-xs font-bold">{user?.firstName?.[0]}{user?.lastName?.[0]}</div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-semibold">{user?.firstName} {user?.lastName}</div>
            <div className="truncate text-[11px] capitalize text-white/45">{user?.role?.replace(/_/g, ' ').toLowerCase()}</div>
          </div>
          <button onClick={logout} title="Sign out" aria-label="Sign out" className="rounded-md p-2 text-white/55 hover:bg-white/10 hover:text-white"><LogOut className="h-4 w-4" /></button>
        </div>
      </div>
    </aside>
    </>
  );
}
