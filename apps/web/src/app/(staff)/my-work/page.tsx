'use client';
import { Suspense } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Camera, CheckCircle2, Plus, Wrench } from 'lucide-react';
import { LIVE_QUERY } from '@/lib/live';
import { useOutbox } from '@/lib/outbox';
import { applyToJobs } from '@/lib/pending';
import { api, errorMessage } from '@/lib/api';
import { useAuthStore } from '@/store/auth';
import { Empty, ErrorBox, Loading, Pill, PRIORITY_STYLE, STATUS_STYLE, dateTimeOf, label, statusText } from '@/components/staff/ui';
import { cn } from '@/lib/utils';

function List() {
  const done = useSearchParams().get('done') === '1';
  const propertyId = useAuthStore(s => s.user?.propertyId);
  const q = useQuery({
    queryKey: ['tech-jobs', propertyId, done],
    queryFn: () => api.get(`/properties/${propertyId}/my/maintenance/jobs`, { params: { scope: done ? 'done' : 'active' } }).then(r => r.data),
    enabled: !!propertyId,
    ...LIVE_QUERY,
  });

  const unsent = useOutbox();
  const jobs: any[] | undefined = applyToJobs(q.data, unsent, done);

  return (
    <div className="space-y-4">
      {!done && <Link href="/my-work/new" className="flex items-center justify-center gap-2 rounded-xl bg-brand-600 py-3 text-sm font-semibold text-white active:bg-brand-700"><Plus className="h-4 w-4" />New work order</Link>}
      <div>
        <h1 className="text-xl font-bold text-slate-900">{done ? 'Finished jobs' : 'Jobs assigned to you'}</h1>
        <p className="text-sm text-slate-500">{done ? 'Last 90 days.' : jobs ? `${jobs.length} to do` : ' '}</p>
      </div>
      {q.isLoading && <Loading />}
      {q.isError && !q.data && <ErrorBox message={errorMessage(q.error, 'Could not load your jobs.')} onRetry={() => q.refetch()} />}
      {jobs && jobs.length === 0 && (
        <Empty icon={done ? <CheckCircle2 className="h-10 w-10" /> : <Wrench className="h-10 w-10" />} title={done ? 'Nothing finished yet' : 'No jobs right now'} hint={done ? undefined : 'Jobs from your manager show up here. You can also create your own.'} />
      )}
      <div className="space-y-2">
        {jobs?.map((j: any) => (
          <Link key={j.id} href={`/my-work/${j.id}`} className={cn('block rounded-xl bg-white p-4 shadow-sm ring-1 active:bg-slate-50', j.priority === 'URGENT' ? 'ring-2 ring-red-300' : 'ring-slate-100')}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-baseline gap-2">
                  <span className="text-xl font-bold text-slate-900">{j.room ? `Room ${j.room.number}` : j.area?.name}</span>
                  {j.room?.floor && <span className="text-xs text-slate-400">{j.room.floor.name}</span>}
                </div>
                <div className="mt-0.5 text-sm font-medium text-slate-700">{j.title}</div>
              </div>
              <div className="flex flex-col items-end gap-1">
                <Pill className={STATUS_STYLE[j.status]}>{statusText(j.status)}</Pill>
                <Pill className={PRIORITY_STYLE[j.priority]}>{label(j.priority)}</Pill>
              </div>
            </div>
            {j.description && <p className="mt-2 line-clamp-2 text-sm text-slate-500">{j.description}</p>}
            <div className="mt-2 flex items-center gap-3 text-xs text-slate-400">
              <span>From {j.reportedBy.name}</span>
              <span>{dateTimeOf(j.createdAt)}</span>
              {j.photos.length > 0 && <span className="flex items-center gap-1 text-brand-600"><Camera className="h-3.5 w-3.5" />{j.photos.length}</span>}
              {j.affectsRoomStatus && <span className="font-medium text-red-600">Room blocked</span>}
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}

export default function MyWorkPage() {
  return <Suspense fallback={<Loading />}><List /></Suspense>;
}
