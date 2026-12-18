'use client';
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Ban, Check, Sparkles, SprayCan } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';

type To = 'CLEAN' | 'DIRTY' | 'OFF_SALE';
const GUEST_IN = ['OCCUPIED_CLEAN', 'OCCUPIED_SERVICE_REQUIRED', 'OCCUPIED_CLEANING_IN_PROGRESS', 'DO_NOT_DISTURB'];
const NOW: Record<string, To> = { CLEAN_VACANT: 'CLEAN', OCCUPIED_CLEAN: 'CLEAN', DIRTY_VACANT: 'DIRTY', OCCUPIED_SERVICE_REQUIRED: 'DIRTY', OUT_OF_SERVICE: 'OFF_SALE' };
const DONE = { CLEAN: 'clean', DIRTY: 'dirty', OFF_SALE: 'off sale' } as const;
const REFRESH = ['floor-view', 'rooms', 'room-tasks', 'dashboard-summary', 'tasks', 'employee-workload', 'out-of-order'];

export function SetStatusPanel({ room, propertyId, unstartedJobs }: { room: { id: string; number: string; status: string }; propertyId: string; unstartedJobs: number }) {
  const qc = useQueryClient();
  const [asking, setAsking] = useState<To | null>(null);
  const guest = GUEST_IN.includes(room.status);
  const outOfOrder = room.status === 'OUT_OF_ORDER';
  const current = NOW[room.status];

  const set = useMutation({
    mutationFn: (to: To) => api.post(`/properties/${propertyId}/rooms/${room.id}/set-status`, { to }).then(r => r.data),
    onSuccess: (data, to) => {
      toast.success(`Room ${room.number} is ${DONE[to]}.${data.cancelledJobs ? ` ${data.cancelledJobs === 1 ? '1 job that had not started was' : `${data.cancelledJobs} jobs that had not started were`} cancelled.` : ''}`);
      setAsking(null);
      REFRESH.forEach(k => qc.invalidateQueries({ queryKey: [k] }));
    },
    onError: e => { toast.error(errorMessage(e, 'Could not change the room.')); setAsking(null); },
  });

  if (outOfOrder) return null;

  // Clean and off sale make an unstarted job pointless, so say so before doing it
  const choose = (to: To) => { if (to !== 'DIRTY' && unstartedJobs > 0) setAsking(to); else set.mutate(to); };
  const options: { to: To; label: string; icon: typeof Check; hint: string }[] = [
    { to: 'CLEAN', label: 'Clean', icon: Sparkles, hint: guest ? 'Occupied, clean' : 'Ready to sell' },
    { to: 'DIRTY', label: 'Dirty', icon: SprayCan, hint: guest ? 'Needs service' : 'Needs a clean' },
    { to: 'OFF_SALE', label: 'Off sale', icon: Ban, hint: guest ? 'After check-out' : 'Not for sale' },
  ];

  return (
    <div>
      <div className="eyebrow mb-1.5">Set room status</div>
      <div className="grid grid-cols-3 gap-2" role="group" aria-label="Set room status">
        {options.map(o => {
          const here = current === o.to;
          const blocked = o.to === 'OFF_SALE' && guest;
          return (
            <button key={o.to} type="button" disabled={here || blocked || set.isPending} onClick={() => choose(o.to)} aria-pressed={here}
              title={blocked ? 'A guest is in this room. Take it off sale after check-out.' : undefined}
              className={cn('flex flex-col items-center gap-0.5 rounded-lg border px-2 py-2 text-sm font-semibold transition-colors',
                here ? 'border-slate-900 bg-slate-900 text-white' : 'border-line bg-white text-slate-700 hover:border-slate-400 hover:bg-slate-50',
                (blocked || set.isPending) && !here && 'opacity-40')}>
              <o.icon className="h-4 w-4" />{o.label}
              <span className={cn('text-[11px] font-normal', here ? 'text-white/70' : 'text-slate-500')}>{here ? 'Now' : o.hint}</span>
            </button>
          );
        })}
      </div>
      {guest && <p className="mt-1.5 text-xs text-slate-500">A guest is in this room, so it stays occupied. To show it as a check-out, switch its job to a check-out clean on the Tasks page.</p>}
      {asking && (
        <div role="alert" className="mt-2 rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-sm">
          <p className="text-amber-900">
            {unstartedJobs === 1 ? '1 cleaning job that has not started' : `${unstartedJobs} cleaning jobs that have not started`} for this room will be cancelled. {asking === 'OFF_SALE' ? 'Take it off sale?' : 'Mark it clean?'}
          </p>
          <div className="mt-2 flex gap-2">
            <button onClick={() => setAsking(null)} className="btn btn-secondary flex-1">Keep the jobs</button>
            <button onClick={() => set.mutate(asking)} disabled={set.isPending} className="btn btn-primary flex-1">{set.isPending ? 'Saving…' : 'Yes, cancel them'}</button>
          </div>
        </div>
      )}
    </div>
  );
}
