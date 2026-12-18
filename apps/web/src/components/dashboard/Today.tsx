'use client';
import Link from 'next/link';
import { CheckCircle2, ChevronRight } from 'lucide-react';
import { ROOM_STATE, ROOM_STATUS_LABELS, cn } from '@/lib/utils';

const UNPAID_LUNCH_MIN = 30;

const GROUPS = [
  { key: 'checkout', label: 'Check-outs to clean', states: ['CHECKOUT_PENDING', 'DIRTY_VACANT'], bar: 'bg-orange-500' },
  { key: 'stayover', label: 'Stayovers due', states: ['OCCUPIED_SERVICE_REQUIRED'], bar: 'bg-blue-500' },
  { key: 'cleaning', label: 'Being cleaned', states: ['CLEANING_IN_PROGRESS', 'OCCUPIED_CLEANING_IN_PROGRESS'], bar: 'bg-amber-400' },
  { key: 'inspect', label: 'To inspect', states: ['CLEAN_AWAITING_INSPECTION'], bar: 'bg-blue-300' },
  { key: 'ready', label: 'Ready to sell', states: ['INSPECTED_READY', 'CLEAN_VACANT'], bar: 'bg-green-600' },
  { key: 'blocked', label: 'Off sale', states: ['OUT_OF_ORDER', 'OUT_OF_SERVICE', 'MAINTENANCE_REQUIRED'], bar: 'bg-fuchsia-700' },
];

export function RoomStrip({ rooms, loading, arrivals, done, total }: { rooms?: any[]; loading: boolean; arrivals: number; done: number; total: number }) {
  const count = (states: string[]) => (rooms ?? []).filter(r => states.includes(r.status)).length;
  return (
    <section className="card grid grid-cols-2 gap-px overflow-hidden bg-line sm:grid-cols-4 xl:grid-cols-8" aria-label="Rooms right now">
      {GROUPS.map(g => {
        const n = count(g.states);
        return (
          <Link key={g.key} href={`/rooms?state=${g.states.join(',')}`} className="group relative bg-white px-4 py-3 hover:bg-slate-50">
            <span className={cn('absolute inset-x-0 top-0 h-[3px]', n > 0 ? g.bar : 'bg-transparent')} />
            <div className={cn('num text-3xl font-semibold leading-none', n === 0 && 'text-slate-300')}>{loading ? '–' : n}</div>
            <div className="mt-1.5 text-xs font-medium text-slate-500 group-hover:text-slate-900">{g.label}</div>
          </Link>
        );
      })}
      <div className="bg-white px-4 py-3">
        <div className="num text-3xl font-semibold leading-none">{arrivals}</div>
        <div className="mt-1.5 text-xs font-medium text-slate-500">Arrivals today</div>
      </div>
      <Link href="/tasks" className="bg-white px-4 py-3 hover:bg-slate-50">
        <div className="num text-3xl font-semibold leading-none">{done}<span className="text-base text-slate-400">/{total}</span></div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full bg-green-600" style={{ width: `${total ? (done / total) * 100 : 0}%` }} /></div>
        <div className="mt-1 text-xs font-medium text-slate-500">Jobs done</div>
      </Link>
    </section>
  );
}

export function RoomBoard({ rooms, loading }: { rooms?: any[]; loading: boolean }) {
  const floors = new Map<string, any[]>();
  for (const r of [...(rooms ?? [])].sort((a, b) => String(a.number).localeCompare(String(b.number), undefined, { numeric: true }))) {
    const name = r.floor?.name ?? 'No floor set';
    floors.set(name, [...(floors.get(name) ?? []), r]);
  }
  const present = Array.from(new Set((rooms ?? []).map(r => r.status))).filter(s => ROOM_STATE[s]);
  return (
    <section className="card p-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-bold">Room board</h2>
        <Link href="/rooms" className="text-xs font-semibold text-brand-700 hover:underline">Open rooms</Link>
      </div>
      {loading && <div className="space-y-2">{[0, 1, 2].map(i => <div key={i} className="skeleton h-9" />)}</div>}
      {!loading && rooms && rooms.length === 0 && <p className="py-8 text-center text-sm text-slate-500">No rooms yet. <Link href="/rooms" className="font-semibold text-brand-700 hover:underline">Add your rooms</Link></p>}
      <div className="space-y-2">
        {Array.from(floors, ([name, list]) => (
          <div key={name} className="flex gap-3">
            <div className="w-14 flex-shrink-0 pt-1.5 text-[11px] font-semibold text-slate-400">{name}</div>
            <div className="grid flex-1 grid-cols-[repeat(auto-fill,minmax(3rem,1fr))] gap-1">
              {list.map(r => (
                <Link key={r.id} href={`/rooms?room=${r.id}`} title={`Room ${r.number}: ${ROOM_STATUS_LABELS[r.status] ?? r.status}`}
                  aria-label={`Room ${r.number}, ${ROOM_STATUS_LABELS[r.status] ?? r.status}`}
                  className={cn('num rounded-md border py-1.5 text-center text-xs font-semibold leading-none hover:brightness-95', ROOM_STATE[r.status]?.tile)}>
                  {r.number}
                </Link>
              ))}
            </div>
          </div>
        ))}
      </div>
      {present.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 border-t border-line pt-3">
          {present.map(s => (
            <li key={s} className="flex items-center gap-1.5 text-[11px] text-slate-500">
              <span className={cn('h-2.5 w-2.5 rounded-[3px]', ROOM_STATE[s].dot)} />{ROOM_STATE[s].short}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export type Attention = { n: number; text: string; href: string; tone: string };

export function NeedsYou({ items }: { items: Attention[] }) {
  return (
    <section className="card p-4">
      <h2 className="mb-2 text-sm font-bold">Needs you</h2>
      {items.length === 0 ? (
        <div className="py-8 text-center">
          <CheckCircle2 className="mx-auto h-6 w-6 text-green-600" />
          <p className="mt-2 text-sm font-semibold">Nothing is waiting on you.</p>
        </div>
      ) : (
        <ul className="divide-y divide-line">
          {items.map(a => (
            <li key={a.text}>
              <Link href={a.href} className="group flex items-center gap-3 py-2.5 hover:bg-slate-50">
                <span className={cn('h-8 w-1 rounded-full', a.tone)} />
                <span className="num w-7 text-xl font-semibold">{a.n}</span>
                <span className="flex-1 text-sm text-slate-600 group-hover:text-slate-900">{a.text}</span>
                <ChevronRight className="h-4 w-4 text-slate-300 group-hover:text-slate-600" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const hm = (m: number) => `${Math.floor(m / 60)}h ${String(Math.round(m % 60)).padStart(2, '0')}m`;

// Booked minutes against paid minutes, so an uneven day is visible before it starts.
export function TeamLoad({ workload }: { workload?: any[] }) {
  const people = (workload ?? []).filter(e => e.schedule || e.taskCount > 0).map(e => {
    const paid = e.schedule?.shiftStart && e.schedule?.shiftEnd
      ? Math.max(0, (new Date(e.schedule.shiftEnd).getTime() - new Date(e.schedule.shiftStart).getTime()) / 60_000 - UNPAID_LUNCH_MIN)
      : 0;
    const jobs: any[] = e.tasks ?? [];
    return {
      ...e, paid,
      checkouts: jobs.filter(t => t.type === 'CLEANING_CHECKOUT').length,
      stayovers: jobs.filter(t => t.type === 'CLEANING_STAYOVER').length,
    };
  }).sort((a, b) => b.estimatedMinutes - a.estimatedMinutes);

  return (
    <section className="card overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3">
        <h2 className="text-sm font-bold">Team today</h2>
        <Link href="/employees" className="text-xs font-semibold text-brand-700 hover:underline">Schedules</Link>
      </div>
      {!workload ? <div className="space-y-2 px-4 pb-4">{[0, 1, 2].map(i => <div key={i} className="skeleton h-8" />)}</div>
        : people.length === 0 ? <p className="border-t border-line px-4 py-8 text-center text-sm text-slate-500">Nobody is scheduled or assigned today. <Link href="/employees" className="font-semibold text-brand-700 hover:underline">Add shifts</Link></p>
        : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[34rem] text-sm">
              <thead>
                <tr className="border-y border-line bg-slate-50 text-left">
                  {['Name', 'Check-outs', 'Stayovers', 'Done', 'Booked time against shift'].map(h => <th key={h} className="eyebrow px-4 py-1.5 font-semibold">{h}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {people.map(e => {
                  const over = e.paid > 0 && e.estimatedMinutes > e.paid;
                  return (
                    <tr key={e.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2"><div className="font-semibold">{e.name}</div><div className="text-xs text-slate-400">{e.jobRole}</div></td>
                      <td className="num px-4 py-2">{e.checkouts || '—'}</td>
                      <td className="num px-4 py-2">{e.stayovers || '—'}</td>
                      <td className="num px-4 py-2">{e.completedCount}/{e.taskCount}</td>
                      <td className="w-[45%] px-4 py-2">
                        <div className="flex items-center gap-3">
                          <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                            <div className={cn('h-full rounded-full', over ? 'bg-red-500' : 'bg-slate-800')} style={{ width: `${e.paid ? Math.min(100, (e.estimatedMinutes / e.paid) * 100) : 0}%` }} />
                          </div>
                          <span className={cn('num w-36 text-right text-xs', over ? 'font-semibold text-red-700' : 'text-slate-500')}>
                            {!e.paid ? `${hm(e.estimatedMinutes)}, no shift` : over ? `over by ${Math.round(e.estimatedMinutes - e.paid)} min` : `${hm(e.estimatedMinutes)} of ${hm(e.paid)}`}
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
    </section>
  );
}
