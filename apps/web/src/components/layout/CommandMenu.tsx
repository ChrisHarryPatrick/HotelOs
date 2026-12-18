'use client';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import * as Dialog from '@radix-ui/react-dialog';
import { useQuery } from '@tanstack/react-query';
import { BedDouble, Search } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuthStore } from '@/store/auth';
import { ROOM_STATE, ROOM_STATUS_LABELS, cn } from '@/lib/utils';
import { NAV_ITEMS } from './nav';
import { canMessage } from '@/lib/messages';

export const OPEN_SEARCH = 'hotelos:search';

export function CommandMenu() {
  const router = useRouter();
  const propertyId = useAuthStore(s => s.user?.propertyId);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [at, setAt] = useState(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen(v => !v); }
    };
    const onAsk = () => setOpen(true);
    window.addEventListener('keydown', onKey);
    window.addEventListener(OPEN_SEARCH, onAsk);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener(OPEN_SEARCH, onAsk); };
  }, []);
  useEffect(() => { if (!open) setQuery(''); setAt(0); }, [open]);

  const rooms = useQuery({
    queryKey: ['rooms', propertyId],
    queryFn: () => api.get(`/properties/${propertyId}/rooms`).then(r => r.data),
    enabled: open && !!propertyId,
  });

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const pages = NAV_ITEMS.filter(i => i.href !== '/messages' || canMessage(useAuthStore.getState().user?.role)).filter(i => !q || i.label.toLowerCase().includes(q))
      .map(i => ({ key: i.href, label: i.label, hint: 'Page', href: i.href, icon: i.icon, dot: '' }));
    const found = q
      ? (rooms.data ?? []).filter((r: any) => String(r.number).toLowerCase().startsWith(q.replace(/^(room|rm)\s*/, ''))).slice(0, 8)
        .map((r: any) => ({ key: r.id, label: `Room ${r.number}`, hint: ROOM_STATUS_LABELS[r.status] ?? r.status, href: `/rooms?room=${r.id}`, icon: BedDouble, dot: ROOM_STATE[r.status]?.dot ?? '' }))
      : [];
    return [...found, ...pages];
  }, [query, rooms.data]);

  const go = (href: string) => { setOpen(false); router.push(href); };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setAt(i => Math.min(i + 1, results.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAt(i => Math.max(i - 1, 0)); }
    else if (e.key === 'Enter' && results[at]) { e.preventDefault(); go(results[at].href); }
  };

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[70] bg-slate-900/40" />
        <Dialog.Content aria-describedby={undefined} className="fixed left-1/2 top-[12vh] z-[70] w-[min(34rem,92vw)] -translate-x-1/2 overflow-hidden rounded-xl border border-line bg-white shadow-2xl">
          <Dialog.Title className="sr-only">Search pages and rooms</Dialog.Title>
          <div className="flex items-center gap-2 border-b border-line px-3">
            <Search className="h-4 w-4 text-slate-400" />
            <input value={query} onChange={e => { setQuery(e.target.value); setAt(0); }} onKeyDown={onKeyDown} placeholder="Room number or page" aria-label="Room number or page"
              data-bare className="h-12 flex-1 bg-transparent text-sm placeholder:text-slate-400" />
            <span className="kbd">esc</span>
          </div>
          <ul className="max-h-80 overflow-y-auto p-1.5" role="listbox">
            {rooms.isError && query && <li className="px-3 py-2 text-xs text-red-700">Rooms could not be loaded. Pages still work.</li>}
            {results.length === 0 && <li className="px-3 py-6 text-center text-sm text-slate-500">Nothing matches “{query}”.</li>}
            {results.map((r, i) => (
              <li key={r.key} role="option" aria-selected={i === at}>
                <button onClick={() => go(r.href)} onMouseMove={() => setAt(i)}
                  className={cn('flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm', i === at ? 'bg-slate-100 text-slate-900' : 'text-slate-600')}>
                  <r.icon className="h-4 w-4 text-slate-400" />
                  <span className="flex-1 font-medium">{r.label}</span>
                  {r.dot && <span className={cn('h-2 w-2 rounded-full', r.dot)} />}
                  <span className="text-xs text-slate-400">{r.hint}</span>
                </button>
              </li>
            ))}
          </ul>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
