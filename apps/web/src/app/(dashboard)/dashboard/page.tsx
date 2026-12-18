'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useAuthStore } from '@/store/auth';
import { api, errorMessage } from '@/lib/api';
import { cn, timeAgo } from '@/lib/utils';
import { Attention, NeedsYou, RoomBoard, RoomStrip, TeamLoad } from '@/components/dashboard/Today';
import { ErrorBox } from '@/components/ui/states';
import { StaffingOutlook } from '@/components/dashboard/StaffingOutlook';
import { OutOfOrderItem, RoomOutOfOrderModal, fmtDay, useOutOfOrderList } from '@/components/rooms/OutOfOrder';
import { AreaPlanModal, AreasDuePanel, AreasDuePopup, dayName, nextPlanned, useAreasDue } from '@/components/dashboard/AreasDue';
import { Ban, Building2, RefreshCw, BedDouble } from 'lucide-react';

const AREA_STATE: Record<string, { label: string; dot: string; chip: string }> = {
  in_progress: { label: 'Being cleaned', dot: 'bg-yellow-400', chip: 'bg-yellow-50 text-yellow-800' },
  to_clean: { label: 'To clean', dot: 'bg-amber-500', chip: 'bg-amber-50 text-amber-800' },
  done: { label: 'Cleaned today', dot: 'bg-green-500', chip: 'bg-green-50 text-green-700' },
  none: { label: 'No task today', dot: 'bg-slate-300', chip: 'bg-slate-100 text-slate-500' },
};

export default function DashboardPage() {
  const user = useAuthStore(s => s.user);
  const propertyId = user?.propertyId;

  const { data: summary, isLoading, isError, error, refetch, isFetching, dataUpdatedAt } = useQuery({
    queryKey: ['dashboard-summary', propertyId],
    queryFn: () => propertyId ? api.get(`/properties/${propertyId}/dashboard/summary`).then(r => r.data) : null,
    enabled: !!propertyId,
    refetchInterval: 60_000,
  });

  const { data: areasDue } = useAreasDue(propertyId);
  const [openArea, setOpenArea] = useState<string | null>(null);
  const { data: ooo = [] } = useOutOfOrderList(propertyId);
  const [oooRoom, setOooRoom] = useState<{ id: string; number: string } | null>(null);

  const { data: workload } = useQuery({
    queryKey: ['employee-workload', propertyId],
    queryFn: () => propertyId ? api.get(`/properties/${propertyId}/dashboard/employee-workload`).then(r => r.data) : null,
    enabled: !!propertyId,
    refetchInterval: 60_000,
  });

  const board = useQuery({
    queryKey: ['rooms', propertyId],
    queryFn: () => api.get(`/properties/${propertyId}/rooms`).then(r => r.data),
    enabled: !!propertyId,
    refetchInterval: 30_000,
  });

  if (!propertyId) {
    return (
      <div className="flex flex-col items-center justify-center h-64 text-center">
        <BedDouble className="w-12 h-12 text-slate-300 mb-4" />
        <h2 className="text-lg font-semibold text-slate-700">No property selected</h2>
        <p className="text-slate-500 text-sm mt-1">Go to <a href="/properties" className="text-brand-600 underline">Properties</a> to set up your hotel.</p>
      </div>
    );
  }

  if (isError && !summary) {
    return <ErrorBox message={errorMessage(error, 'The dashboard could not load.')} onRetry={() => refetch()} />;
  }

  if (isLoading) {
    return (
      <div className="space-y-4" role="status" aria-label="Loading the dashboard">
        <div className="skeleton h-9 w-64" />
        <div className="skeleton h-24" />
        <div className="grid gap-4 xl:grid-cols-3"><div className="skeleton h-72 xl:col-span-2" /><div className="skeleton h-72" /></div>
        <div className="skeleton h-48" />
      </div>
    );
  }

  const rooms = summary?.rooms ?? {};
  const tasks = summary?.tasks ?? {};
  const reservations = summary?.reservations ?? {};
  const maint = summary?.maintenance ?? { pending: 0, awaitingApproval: 0, unassigned: 0 };
  const areas: any[] = summary?.areas ?? [];
  const areasCleaned = areas.filter(a => a.state === 'done').length;
  const areasOpen = areas.filter(a => a.state === 'to_clean' || a.state === 'in_progress').length;
  const today = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  const areasWaiting = areasDue?.areas.filter(a => a.state === 'due' || a.state === 'overdue').length ?? 0;
  const attention: Attention[] = ([
    { n: tasks.urgent ?? 0, text: 'urgent jobs not started', href: '/tasks', tone: 'bg-red-500' },
    { n: tasks.overdue ?? 0, text: 'jobs past their due time', href: '/tasks', tone: 'bg-red-500' },
    { n: maint.awaitingApproval, text: 'repairs waiting for your approval', href: '/maintenance', tone: 'bg-amber-500' },
    { n: maint.unassigned, text: 'work orders with nobody on them', href: '/maintenance', tone: 'bg-amber-500' },
    { n: tasks.pending ?? 0, text: 'jobs with no housekeeper', href: '/tasks', tone: 'bg-amber-500' },
    { n: summary?.leave?.pending ?? 0, text: 'time off requests to answer', href: '/time-off', tone: 'bg-blue-500' },
    { n: areasWaiting, text: 'public areas due for cleaning', href: '/areas', tone: 'bg-blue-500' },
    { n: ooo.filter(r => r.noRecord).length, text: 'out of order rooms with no return date', href: '/rooms?state=OUT_OF_ORDER', tone: 'bg-fuchsia-700' },
  ] as Attention[]).filter(a => a.n > 0);

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">{today}</p>
          <h1 className="text-2xl font-bold">{user?.property?.name ?? 'Today'}</h1>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-slate-500" aria-live="polite">{isFetching || board.isFetching ? 'Updating…' : dataUpdatedAt ? `Updated ${timeAgo(new Date(dataUpdatedAt).toISOString())}` : ''}</span>
          <button onClick={() => { refetch(); board.refetch(); }} disabled={isFetching} aria-label="Refresh" className="btn btn-secondary px-2.5"><RefreshCw className={cn('h-4 w-4', isFetching && 'animate-spin')} /></button>
          <Link href="/tasks" className="btn btn-primary">Assign rooms</Link>
        </div>
      </header>

      {board.isError && <ErrorBox message="The room board could not load." onRetry={() => board.refetch()} />}

      <RoomStrip rooms={board.data} loading={board.isLoading} arrivals={reservations.arrivalsToday ?? 0} done={tasks.completed ?? 0} total={tasks.total ?? 0} />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)]">
        <RoomBoard rooms={board.data} loading={board.isLoading} />
        <NeedsYou items={attention} />
      </div>

      <TeamLoad workload={workload} />

      {ooo.length > 0 && (
        <div className="bg-white rounded-xl border border-fuchsia-200 shadow-sm p-5">
          <div className="flex items-center gap-2 mb-3 flex-wrap">
            <h2 className="font-semibold text-slate-900 flex items-center gap-2"><Ban className="w-4 h-4 text-fuchsia-600" />Out of order rooms</h2>
            <span className="text-xs text-slate-400">{ooo.length} room{ooo.length === 1 ? '' : 's'} not available to sell or clean</span>
            <Link href="/rooms" className="ml-auto text-xs font-medium text-brand-600 hover:underline">Room grid</Link>
          </div>
          <ul className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2">
            {ooo.map((r: OutOfOrderItem) => (
              <li key={r.id}>
                <button onClick={() => setOooRoom({ id: r.roomId, number: r.number })} className="w-full rounded-lg border border-fuchsia-200 bg-fuchsia-50 p-3 text-left hover:bg-fuchsia-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-500">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-base font-bold text-fuchsia-900">Room {r.number}</span>
                    <span className="text-xs font-medium text-fuchsia-800">{r.noRecord ? 'no return date' : (r.daysLeft ?? 0) <= 1 ? 'back tomorrow' : `${r.daysLeft} days left`}</span>
                  </div>
                  <div className="mt-0.5 truncate text-sm text-slate-700" title={r.reason ?? undefined}>{r.noRecord ? 'Reason not recorded' : r.reason}</div>
                  <div className="mt-0.5 text-xs text-slate-500">{r.noRecord ? 'Click to set days and reason, or return it' : `Back in service ${fmtDay(r.endDate!)}`}{r.floor ? ` · ${r.floor}` : ''}</div>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <StaffingOutlook />

      <div className="bg-white rounded-xl border border-slate-100 shadow-sm p-5">
        <div className="flex items-center gap-2 mb-4 flex-wrap">
          <h2 className="font-semibold text-slate-900 flex items-center gap-2">
            <Building2 className="w-4 h-4 text-brand-500" />
            Public Areas
          </h2>
          {areas.length > 0 && (
            <span className="text-xs text-slate-400">
              {areasCleaned} cleaned today{areasOpen > 0 ? ` · ${areasOpen} still to do` : ''}
            </span>
          )}
          <Link href="/areas" className="ml-auto text-xs font-medium text-brand-600 hover:underline">Manage areas</Link>
        </div>
        {areas.length === 0 ? (
          <div className="text-center py-8 text-slate-400 text-sm">
            No public areas yet. <Link href="/areas" className="text-brand-600 hover:underline">Add your first area</Link>
          </div>
        ) : (<>
          <AreasDuePanel data={areasDue} propertyId={propertyId} />
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
            {areas.map(a => {
              const st = AREA_STATE[a.state] ?? AREA_STATE.none;
              const goal = areasDue?.areas.find(x => x.id === a.id);
              const next = goal && areasDue ? nextPlanned(goal, areasDue.today) : undefined;
              return (
                <button key={a.id} type="button" onClick={() => setOpenArea(a.id)} className="flex items-start gap-3 rounded-lg border border-slate-100 p-3 text-left hover:bg-slate-50 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
                  <span className={cn('mt-1.5 h-2.5 w-2.5 rounded-full flex-shrink-0', st.dot)} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-slate-800 truncate">{a.name}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className={cn('text-xs px-2 py-0.5 rounded-full font-medium', st.chip)}>{st.label}</span>
                      {a.assignedTo && a.state !== 'done' && <span className="text-xs text-slate-400 truncate">{a.assignedTo}</span>}
                    </div>
                    <div className="text-xs text-slate-400 mt-1">Last cleaned {timeAgo(a.lastCleanedAt)}</div>
                    {goal?.timesPerWeek ? (
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                        <span>{goal.doneThisWeek} of {goal.timesPerWeek} this week</span>
                        {goal.state === 'overdue' && <span className="rounded-full bg-red-100 px-2 py-0.5 font-medium text-red-700">Overdue</span>}
                        {goal.state === 'due' && <span className="rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-800">Needs cleaning</span>}
                        {next && <span className="rounded-full bg-blue-50 px-2 py-0.5 font-medium text-blue-700">Planned {dayName(next, areasDue!.today)}</span>}
                      </div>
                    ) : <div className="mt-1 text-xs text-slate-400">Cleaned as needed{next ? ` · planned ${dayName(next, areasDue!.today)}` : ''}</div>}
                  </div>
                </button>
              );
            })}
          </div>
        </>)}
      </div>
      {oooRoom && propertyId && <RoomOutOfOrderModal room={oooRoom} propertyId={propertyId} onClose={() => setOooRoom(null)} />}
      <AreasDuePopup data={areasDue} propertyId={propertyId} />
      {(() => {
        const area = areasDue?.areas.find(x => x.id === openArea);
        return area && <AreaPlanModal area={area} today={areasDue!.today} propertyId={propertyId} onClose={() => setOpenArea(null)} />;
      })()}
    </div>
  );
}