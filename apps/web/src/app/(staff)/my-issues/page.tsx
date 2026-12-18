'use client';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { Plus, Wrench } from 'lucide-react';
import { LIVE_QUERY } from '@/lib/live';
import { api, errorMessage } from '@/lib/api';
import { useAuthStore } from '@/store/auth';
import { AuthImage } from '@/components/staff/AuthImage';
import { Empty, ErrorBox, Loading, Pill, PRIORITY_STYLE, STATUS_STYLE, dateTimeOf, label, statusText } from '@/components/staff/ui';

export default function MyIssuesPage() {
  const propertyId = useAuthStore(s => s.user?.propertyId);
  const q = useQuery({
    queryKey: ['hk-issues', propertyId],
    queryFn: () => api.get(`/properties/${propertyId}/my/housekeeping/issues`).then(r => r.data),
    enabled: !!propertyId,
    ...LIVE_QUERY,
  });

  return (
    <div className="space-y-4">
      <Link href="/my-issues/new" className="flex items-center justify-center gap-2 rounded-xl bg-brand-600 py-3.5 text-sm font-semibold text-white active:bg-brand-700"><Plus className="h-4 w-4" />Report a problem</Link>
      {q.isLoading && <Loading />}
      {q.isError && !q.data && <ErrorBox message={errorMessage(q.error, 'Could not load your reports.')} onRetry={() => q.refetch()} />}
      {q.data && q.data.length === 0 && <Empty icon={<Wrench className="h-10 w-10" />} title="You have not reported anything" hint="Broken things, leaks, missing items: report them here and maintenance will see them with your photos." />}
      <div className="space-y-2">
        {q.data?.map((r: any) => (
          <div key={r.id} className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-100">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="font-semibold text-slate-900">{r.title}</div>
                <div className="text-xs text-slate-500">{r.room ? `Room ${r.room.number}` : r.area?.name} · {dateTimeOf(r.createdAt)}</div>
                {r.isGuestDamage && <Pill className="mt-1 bg-rose-100 text-rose-700">Guest damage</Pill>}
              </div>
              <Pill className={STATUS_STYLE[r.status]}>{statusText(r.status)}</Pill>
            </div>
            {r.description && <p className="mt-2 line-clamp-3 text-sm text-slate-600">{r.description}</p>}
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-400">
              <Pill className={PRIORITY_STYLE[r.priority]}>{label(r.priority)}</Pill>
              {r.assignedTechnician ? <span>Assigned to {r.assignedTechnician.firstName}</span> : <span>Waiting for a manager to assign it</span>}
            </div>
            {['RESOLVED', 'CLOSED'].includes(r.status) && r.resolutionNotes && <p className="mt-2 rounded-lg bg-green-50 p-2 text-xs text-green-800">{r.status === 'CLOSED' ? 'Fixed' : 'Maintenance says done'}: {r.resolutionNotes}</p>}
            {r.photos.length > 0 && (
              <div className="mt-3 flex gap-2 overflow-x-auto">
                {r.photos.map((p: any) => <AuthImage key={p.id} zoomable url={`/properties/${propertyId}/maintenance/${r.id}/photos/${p.id}`} alt="Problem photo" className="h-16 w-16 flex-shrink-0 rounded-lg object-cover" />)}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
