'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useAuthStore } from '@/store/auth';
import { api, errorMessage } from '@/lib/api';
import { RoomStrip, TeamLoad } from '@/components/dashboard/Today';
import { ErrorBox, Loading } from '@/components/ui/states';

export default function ReportsPage() {
  const propertyId = useAuthStore(s => s.user?.propertyId);
  const get = (path: string) => () => api.get(`/properties/${propertyId}/${path}`).then(r => r.data);
  const summary = useQuery({ queryKey: ['dashboard-summary', propertyId], queryFn: get('dashboard/summary'), enabled: !!propertyId });
  const rooms = useQuery({ queryKey: ['rooms', propertyId], queryFn: get('rooms'), enabled: !!propertyId });
  const workload = useQuery({ queryKey: ['employee-workload', propertyId], queryFn: get('dashboard/employee-workload'), enabled: !!propertyId });

  const failed = [summary, rooms, workload].find(q => q.isError);
  const tasks = summary.data?.tasks ?? {};
  const rows: [string, number][] = [
    ['Not yet given to anyone', tasks.pending ?? 0],
    ['Assigned, not started', tasks.assigned ?? 0],
    ['Being done now', tasks.inProgress ?? 0],
    ['Done', tasks.completed ?? 0],
    ['Past their due time', tasks.overdue ?? 0],
  ];

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Today’s report</h1>
          <p className="mt-0.5 text-sm text-slate-500">Where the day stands. Past days and spreadsheet downloads are in the Activity Log.</p>
        </div>
        <Link href="/activity" className="btn btn-secondary">Past records</Link>
      </header>

      {failed && <ErrorBox message={errorMessage(failed.error, 'Part of this report could not load.')} onRetry={() => { summary.refetch(); rooms.refetch(); workload.refetch(); }} />}

      {summary.isLoading ? <Loading rows={2} /> : (
        <>
          <RoomStrip rooms={rooms.data} loading={rooms.isLoading} arrivals={summary.data?.reservations?.arrivalsToday ?? 0} done={tasks.completed ?? 0} total={tasks.total ?? 0} />
          <section className="card overflow-hidden">
            <h2 className="border-b border-line px-4 py-3 text-sm font-bold">Jobs today</h2>
            <dl className="divide-y divide-line">
              {rows.map(([name, n]) => (
                <div key={name} className="flex items-center justify-between px-4 py-2 text-sm">
                  <dt className="text-slate-600">{name}</dt>
                  <dd className="num font-semibold">{n}</dd>
                </div>
              ))}
            </dl>
          </section>
          <TeamLoad workload={workload.data} />
        </>
      )}
    </div>
  );
}
