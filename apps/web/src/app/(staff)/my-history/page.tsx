'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, History } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { useAuthStore } from '@/store/auth';
import { TASK_TYPE_LABELS, cn } from '@/lib/utils';
import { serviceLabel } from '@/components/staff/ServicePicker';
import { Empty, ErrorBox, Loading, dateTimeOf, label } from '@/components/staff/ui';

const RANGES = [[7, '7 days'], [30, '30 days'], [90, '90 days']] as const;

export default function MyHistoryPage() {
  const propertyId = useAuthStore(s => s.user?.propertyId);
  const [days, setDays] = useState(30);
  const [page, setPage] = useState(1);

  const q = useQuery({
    queryKey: ['hk-history', propertyId, days, page],
    queryFn: () => api.get(`/properties/${propertyId}/my/housekeeping/history`, { params: { days, page } }).then(r => r.data),
    enabled: !!propertyId,
    placeholderData: prev => prev,
  });
  const d = q.data;
  const hours = d ? (d.summary.totalMinutes / 60).toFixed(1) : '0';

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        {RANGES.map(([v, text]) => (
          <button key={v} onClick={() => { setDays(v); setPage(1); }} className={cn('flex-1 rounded-lg py-2 text-sm font-medium', days === v ? 'bg-brand-600 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200')}>{text}</button>
        ))}
      </div>

      {q.isLoading && <Loading />}
      {q.isError && !q.data && <ErrorBox message={errorMessage(q.error, 'Could not load your history.')} onRetry={() => q.refetch()} />}

      {d && (
        <>
          <div className="grid grid-cols-3 gap-2 rounded-xl bg-white p-4 text-center shadow-sm ring-1 ring-slate-100">
            <div><div className="text-xl font-bold text-slate-900">{d.summary.rooms}</div><div className="text-xs text-slate-400">Rooms cleaned</div></div>
            <div><div className="text-xl font-bold text-slate-900">{hours}h</div><div className="text-xs text-slate-400">Time on rooms</div></div>
            <div><div className="text-xl font-bold text-slate-900">{d.summary.averageMinutes ?? '–'}{d.summary.averageMinutes ? ' min' : ''}</div><div className="text-xs text-slate-400">Average per room</div></div>
          </div>

          {d.items.length === 0 ? (
            <Empty icon={<History className="h-10 w-10" />} title="No finished rooms yet" hint={`Rooms you finish will appear here (last ${days} days).`} />
          ) : (
            <div className="divide-y divide-slate-100 rounded-xl bg-white shadow-sm ring-1 ring-slate-100">
              {d.items.map((t: any) => (
                <div key={t.id} className="flex items-center gap-3 p-4">
                  <CheckCircle2 className="h-5 w-5 flex-shrink-0 text-green-500" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2">
                      <span className="text-base font-semibold text-slate-900">{t.room ? `Room ${t.room.number}` : t.area?.name ?? t.title}</span>
                      <span className="truncate text-xs text-slate-500">{TASK_TYPE_LABELS[t.type] ?? label(t.type)}</span>
                    </div>
                    <div className="text-xs text-slate-400">{t.completedAt ? dateTimeOf(t.completedAt) : ''}{serviceLabel(t.serviceProvided) ? ` · ${serviceLabel(t.serviceProvided)}` : ''}</div>
                  </div>
                  <div className="text-right text-sm text-slate-600">{t.actualMinutes ? `${t.actualMinutes} min` : ''}</div>
                </div>
              ))}
            </div>
          )}

          {(page > 1 || d.hasMore) && (
            <div className="flex items-center justify-between">
              <button disabled={page === 1} onClick={() => setPage(p => p - 1)} className="rounded-lg bg-white px-4 py-2 text-sm font-medium text-slate-600 ring-1 ring-slate-200 disabled:opacity-40">Newer</button>
              <span className="text-xs text-slate-400">Page {page}</span>
              <button disabled={!d.hasMore} onClick={() => setPage(p => p + 1)} className="rounded-lg bg-white px-4 py-2 text-sm font-medium text-slate-600 ring-1 ring-slate-200 disabled:opacity-40">Older</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
