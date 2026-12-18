'use client';
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ChevronDown, Download, History, Search } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { useAuthStore } from '@/store/auth';
import { cn } from '@/lib/utils';

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const ago = (n: number) => iso(new Date(Date.now() - n * 86_400_000));
const input = 'rounded-lg border border-slate-200 px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500';
const when = (s: string) => new Date(s).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const TYPE: Record<string, string> = { CLEANING_CHECKOUT: 'Checkout', CLEANING_STAYOVER: 'Stayover', CLEANING_PUBLIC_AREA: 'Public area', CLEANING_DEEP: 'Deep clean', CLEANING_LIGHT: 'Light clean' };
const label = (s: string) => TYPE[s] ?? s.toLowerCase().replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase());

async function download(url: string, params: Record<string, string | undefined>, fallbackName: string) {
  try {
    const res = await api.get(url, { params, responseType: 'blob' });
    const name = /filename="([^"]+)"/.exec(res.headers['content-disposition'] ?? '')?.[1] ?? fallbackName;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(res.data);
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast.success(`Downloaded ${name}`);
  } catch (e: any) {
    let msg = errorMessage(e, 'The download failed.');
    try { const t = await e?.response?.data?.text?.(); if (t) msg = JSON.parse(t).message ?? msg; } catch { }
    toast.error(Array.isArray(msg) ? msg.join(' ') : msg);
  }
}

export default function ActivityPage() {
  const propertyId = useAuthStore(s => s.user?.propertyId);
  const [view, setView] = useState<'log' | 'work' | 'leave'>('log');
  const [from, setFrom] = useState(ago(7));
  const [to, setTo] = useState(iso(new Date()));
  const base = `/properties/${propertyId}`;
  const badRange = !from || !to || to < from;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900"><History className="h-6 w-6 text-brand-500" />Activity Log &amp; Records</h1>
        <p className="mt-0.5 text-sm text-slate-500">Everything that was changed, by whom and when, plus a record of all cleaning work. Download any date range as a spreadsheet.</p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex rounded-lg bg-slate-100 p-1" role="tablist">
          {([['log', 'Activity log'], ['work', 'Work records'], ['leave', 'Time off']] as const).map(([k, l]) => (
            <button key={k} role="tab" aria-selected={view === k} onClick={() => setView(k)} className={cn('rounded-md px-4 py-1.5 text-sm font-medium transition', view === k ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700')}>{l}</button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm text-slate-500">
          From <input type="date" value={from} max={to || undefined} onChange={e => setFrom(e.target.value)} className={input} />
          to <input type="date" value={to} min={from || undefined} onChange={e => setTo(e.target.value)} className={input} />
          {[['Today', 0], ['7 days', 7], ['30 days', 30], ['90 days', 90]].map(([l, n]) => (
            <button key={l} onClick={() => { setFrom(ago(n as number)); setTo(iso(new Date())); }} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-200">{l}</button>
          ))}
        </div>
      </div>
      {badRange && <p className="text-sm text-amber-700">Choose a start date that is on or before the end date.</p>}

      {!badRange && propertyId && view === 'log' && <Log base={base} from={from} to={to} />}
      {!badRange && propertyId && view === 'work' && <Work base={base} from={from} to={to} />}
      {!badRange && propertyId && view === 'leave' && (
        <div className="rounded-xl border border-slate-100 bg-white p-6 shadow-sm">
          <p className="text-sm text-slate-600">A spreadsheet of every time off request that touches {from} to {to}, with who decided and when. Waiting requests are managed on the <a href="/time-off" className="text-brand-600 underline">Time Off page</a>.</p>
          <button onClick={() => download(`${base}/records/leave/export`, { from, to }, `time-off-${from}-to-${to}.csv`)} className="mt-4 flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"><Download className="h-4 w-4" />Download time off (CSV)</button>
        </div>
      )}
    </div>
  );
}

function Log({ base, from, to }: { base: string; from: string; to: string }) {
  const [action, setAction] = useState('');
  const [q, setQ] = useState('');
  const [typed, setTyped] = useState('');
  const [page, setPage] = useState(1);
  const [openRow, setOpenRow] = useState<string | null>(null);
  useEffect(() => { const t = setTimeout(() => { setQ(typed.trim()); setPage(1); }, 350); return () => clearTimeout(t); }, [typed]);
  useEffect(() => setPage(1), [from, to, action]);

  const list = useQuery({
    queryKey: ['activity', base, from, to, action, q, page],
    queryFn: () => api.get(`${base}/activity`, { params: { from, to, action: action || undefined, q: q || undefined, page } }).then(r => r.data),
    placeholderData: prev => prev,
  });
  const d = list.data;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-slate-400" />
          <input value={typed} onChange={e => setTyped(e.target.value)} placeholder="Search by person or action" aria-label="Search the activity log" className={cn(input, 'w-64 pl-8')} />
        </div>
        <select value={action} onChange={e => setAction(e.target.value)} aria-label="Filter by what happened" className={input}>
          <option value="">Everything</option>
          {(d?.filters.actions ?? []).map((a: any) => <option key={a.action} value={a.action}>{a.label} ({a.count})</option>)}
        </select>
        <button onClick={() => download(`${base}/activity/export`, { from, to, action: action || undefined, q: q || undefined }, `activity-${from}-to-${to}.csv`)} className="ml-auto flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"><Download className="h-4 w-4" />Download (CSV)</button>
      </div>

      {list.isError && <div className="rounded-xl border border-red-100 bg-red-50 p-4 text-sm text-red-700">{errorMessage(list.error, 'Could not load the log.')} <button className="ml-2 underline" onClick={() => list.refetch()}>Try again</button></div>}
      {list.isLoading && <div className="space-y-2">{[0, 1, 2, 3].map(i => <div key={i} className="h-12 animate-pulse rounded-lg bg-slate-100" />)}</div>}
      {d && d.items.length === 0 && <div className="rounded-xl border border-dashed border-slate-200 bg-white py-12 text-center text-sm text-slate-400">Nothing recorded for these dates and filters.</div>}

      {d && d.items.length > 0 && (
        <div className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-100 bg-white shadow-sm">
          {d.items.map((r: any) => {
            const isOpen = openRow === r.id;
            return (
              <div key={r.id}>
                <button onClick={() => setOpenRow(isOpen ? null : r.id)} aria-expanded={isOpen} className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-slate-50">
                  <div className="w-28 flex-shrink-0 text-xs text-slate-400">{when(r.at)}</div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-slate-800">{r.label}</div>
                    <div className="truncate text-sm text-slate-500">{r.summary || '—'}</div>
                  </div>
                  <div className="hidden text-right text-xs text-slate-500 sm:block">{r.who}{r.role && <div className="text-slate-400">{r.role.toLowerCase().replace(/_/g, ' ')}</div>}</div>
                  <ChevronDown className={cn('mt-1 h-4 w-4 flex-shrink-0 text-slate-300 transition', isOpen && 'rotate-180')} />
                </button>
                {isOpen && (
                  <div className="space-y-1 bg-slate-50 px-4 py-3 text-xs text-slate-600">
                    <div><span className="text-slate-400">Who:</span> {r.who} · <span className="text-slate-400">Record:</span> {r.resource}{r.resourceId ? ` ${r.resourceId}` : ''} · <span className="text-slate-400">Code:</span> {r.action}</div>
                    {r.details && <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded bg-white p-2 ring-1 ring-slate-100">{JSON.stringify(r.details, null, 2)}</pre>}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      {d && (
        <div className="flex items-center justify-between text-sm text-slate-500">
          <span>{d.total} entr{d.total === 1 ? 'y' : 'ies'}</span>
          <div className="flex items-center gap-2">
            <button disabled={page <= 1} onClick={() => setPage(p => p - 1)} className="rounded-lg border border-slate-200 px-3 py-1 disabled:opacity-40">Newer</button>
            <span>Page {d.page}</span>
            <button disabled={!d.hasMore} onClick={() => setPage(p => p + 1)} className="rounded-lg border border-slate-200 px-3 py-1 disabled:opacity-40">Older</button>
          </div>
        </div>
      )}
    </div>
  );
}

function Work({ base, from, to }: { base: string; from: string; to: string }) {
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [from, to]);
  const q = useQuery({
    queryKey: ['work-records', base, from, to, page],
    queryFn: () => api.get(`${base}/records/work`, { params: { from, to, page } }).then(r => r.data),
    placeholderData: prev => prev,
  });
  const d = q.data;
  const STATUS_TEXT: Record<string, string> = { COMPLETED: 'Done', INSPECTED: 'Inspected', CANCELLED: 'Cancelled', IN_PROGRESS: 'In progress', ASSIGNED: 'Assigned', PENDING: 'Pending' };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-sm text-slate-500">
        {d && Object.entries(d.byStatus).map(([k, n]) => <span key={k} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-600">{STATUS_TEXT[k] ?? label(k)}: {n as number}</span>)}
        <button onClick={() => download(`${base}/records/work/export`, { from, to }, `work-records-${from}-to-${to}.csv`)} className="ml-auto flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"><Download className="h-4 w-4" />Download (CSV)</button>
      </div>
      {q.isError && <div className="rounded-xl border border-red-100 bg-red-50 p-4 text-sm text-red-700">{errorMessage(q.error, 'Could not load the records.')} <button className="ml-2 underline" onClick={() => q.refetch()}>Try again</button></div>}
      {q.isLoading && <div className="h-40 animate-pulse rounded-xl bg-slate-100" />}
      {d && d.items.length === 0 && <div className="rounded-xl border border-dashed border-slate-200 bg-white py-12 text-center text-sm text-slate-400">No cleaning work for these dates.</div>}
      {d && d.items.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-slate-100 bg-white shadow-sm">
          <table className="w-full min-w-[820px] text-sm">
            <thead><tr className="border-b border-slate-100 text-left text-xs text-slate-500">{['Date', 'Where', 'Job', 'Status', 'Who', 'Finished', 'Minutes', 'Notes'].map(h => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr></thead>
            <tbody>
              {d.items.map((t: any) => (
                <tr key={t.id} className="border-b border-slate-50 align-top">
                  <td className="whitespace-nowrap px-3 py-2 text-slate-500">{t.date ?? '—'}</td>
                  <td className="px-3 py-2 font-medium text-slate-800">{t.place || '—'}</td>
                  <td className="px-3 py-2 text-slate-600">{label(t.type)}{t.serviceProvided ? <div className="text-xs text-slate-400">{label(t.serviceProvided)}</div> : null}</td>
                  <td className="px-3 py-2 text-slate-600">{STATUS_TEXT[t.status] ?? label(t.status)}</td>
                  <td className="px-3 py-2 text-slate-600">{t.assignedTo ?? <span className="text-slate-300">Unassigned</span>}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-slate-500">{t.completedAt ? when(t.completedAt) : '—'}</td>
                  <td className="px-3 py-2 text-slate-600">{t.actualMinutes ?? '—'}<span className="text-xs text-slate-300"> / {t.estimatedMinutes ?? '—'}</span></td>
                  <td className="max-w-[16rem] px-3 py-2 text-xs text-slate-500">{[t.managerNote && `Manager: ${t.managerNote}`, t.staffNote && `Staff: ${t.staffNote}`].filter(Boolean).join(' · ') || ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {d && d.total > 0 && (
        <div className="flex items-center justify-between text-sm text-slate-500">
          <span>{d.total} task{d.total === 1 ? '' : 's'} · minutes are actual / expected</span>
          <div className="flex items-center gap-2">
            <button disabled={page <= 1} onClick={() => setPage(p => p - 1)} className="rounded-lg border border-slate-200 px-3 py-1 disabled:opacity-40">Previous</button>
            <span>Page {d.page}</span>
            <button disabled={!d.hasMore} onClick={() => setPage(p => p + 1)} className="rounded-lg border border-slate-200 px-3 py-1 disabled:opacity-40">Next</button>
          </div>
        </div>
      )}
    </div>
  );
}
