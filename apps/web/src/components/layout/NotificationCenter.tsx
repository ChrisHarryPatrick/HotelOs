'use client';
import { useEffect, useRef } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { useAuthStore } from '@/store/auth';
import { NotificationItem, useNotifications } from '@/lib/notifications';
import { preview, useContacts } from '@/lib/messages';

const REMIND_EVERY_MS = 30 * 60_000; // an overdue item is raised again every half hour until someone deals with it
const store = (userId: string) => `hotelos_alerts_${userId}`;
const sectionPath = (s: NotificationItem['section']) => (s === 'time-off' ? '/time-off' : '/maintenance');

function read(userId: string): Record<string, { announced: number; reminded: number }> {
  try { return JSON.parse(localStorage.getItem(store(userId)) ?? '{}'); } catch { return {}; }
}

export function NotificationCenter() {
  const user = useAuthStore(s => s.user);
  const { data } = useNotifications();
  const pathname = usePathname();
  const router = useRouter();
  const qc = useQueryClient();
  const marking = useRef(false);
  const contacts = useContacts().data;
  const unreadMessages = contacts?.unread ?? 0;
  const announced = useRef(new Set<string>());

  useEffect(() => {
    if (!contacts) return;
    for (const p of contacts.people) {
      const m = p.last;
      if (!m || !m.fromStaff || !p.unread || announced.current.has(m.id)) continue;
      announced.current.add(m.id);
      if (!pathname.startsWith('/messages')) toast(`Message from ${p.name}`, { description: preview(m).slice(0, 140), duration: 15_000, action: { label: 'Open', onClick: () => router.push(`/messages?with=${p.employeeId}`) } });
    }
  }, [contacts, pathname, router]);

  // Count in the browser tab title, so a waiting request is noticed from another tab
  useEffect(() => {
    const n = (data?.counts.timeOff.total ?? 0) + (data?.counts.maintenance.total ?? 0) + unreadMessages;
    const base = document.title.replace(/^\(\d+\)\s*/, '');
    document.title = n > 0 ? `(${n}) ${base}` : base;
    return () => { document.title = base; };
  }, [data, unreadMessages, pathname]);

  useEffect(() => {
    if (!data || marking.current) return;
    const open = data.items.filter(i => !i.seen && pathname.startsWith(sectionPath(i.section)));
    if (!open.length) return;
    marking.current = true;
    api.post(`/properties/${user?.propertyId}/notifications/seen`, { keys: open.map(i => i.key) })
      .then(() => qc.invalidateQueries({ queryKey: ['notifications'] }))
      .catch(() => { /* read-only accounts cannot mark; the badge simply stays */ })
      .finally(() => { marking.current = false; });
  }, [data, pathname, user?.propertyId, qc]);

  useEffect(() => {
    if (!data || !user) return;
    const now = Date.now();
    const log = read(user.id);
    const onPage = (i: NotificationItem) => pathname.startsWith(sectionPath(i.section));
    const go = (path: string) => ({ label: 'Open', onClick: () => router.push(path) });

    const fresh = data.items.filter(i => !i.seen && !log[i.key]?.announced && !onPage(i));
    const overdue = data.items.filter(i => i.overdue && !onPage(i) && now - (log[i.key]?.reminded ?? 0) > REMIND_EVERY_MS && !fresh.includes(i));

    if (fresh.length > 3) {
      const t = fresh.filter(i => i.section === 'time-off').length, m = fresh.length - t;
      toast.info(`${fresh.length} new requests are waiting`, { description: [t && `${t} time off`, m && `${m} maintenance`, fresh.some(i => i.overdue) && `${fresh.filter(i => i.overdue).length} overdue`].filter(Boolean).join(', '), duration: 15_000, action: go(t >= m ? '/time-off' : '/maintenance') });
    } else {
      for (const i of fresh) {
        if (i.overdue) toast.warning(`Overdue: ${i.title}`, { description: [i.detail, i.overdueReason].filter(Boolean).join(' · '), duration: 20_000, action: go(i.link) });
        else toast(i.title, { description: i.detail, duration: 15_000, action: go(i.link) });
      }
    }
    if (overdue.length) {
      const first = overdue[0];
      toast.warning(overdue.length === 1 ? `Overdue: ${first.title}` : `${overdue.length} requests are overdue`, {
        description: overdue.length === 1 ? first.overdueReason ?? undefined : overdue.slice(0, 3).map(i => i.title).join(' · '), duration: 20_000, action: go(first.link),
      });
    }
    if (fresh.length || overdue.length) {
      for (const i of fresh) log[i.key] = { announced: now, reminded: log[i.key]?.reminded ?? 0 };
      for (const i of overdue) log[i.key] = { announced: log[i.key]?.announced ?? now, reminded: now };
      const live = new Set(data.items.map(i => i.key));
      for (const k of Object.keys(log)) if (!live.has(k)) delete log[k];
      try { localStorage.setItem(store(user.id), JSON.stringify(log)); } catch { /* storage full or blocked: alerts may repeat, nothing breaks */ }
    }
  }, [data, user, pathname, router]);

  return null;
}
