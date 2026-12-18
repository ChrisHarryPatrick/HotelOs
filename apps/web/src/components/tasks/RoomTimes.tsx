'use client';
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Save } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';

type Key = string;
const GROUPS: { title: string; note: string; fields: [Key, string][] }[] = [
  { title: 'Check-out', note: 'Full clean of a vacated room.', fields: [['checkoutKing', '1 king bed'], ['checkoutDouble', '2 beds'], ['checkoutUnknown', 'Bed type not known']] },
  { title: 'Stayover, morning estimate', note: 'Before the guest has chosen. A blend of full and partial service.', fields: [['stayoverKing', '1 king bed'], ['stayoverDouble', '2 beds'], ['stayoverUnknown', 'Bed type not known']] },
  { title: 'Stayover, complete service', note: 'Once the housekeeper records a full refresh.', fields: [['completeKing', '1 king bed'], ['completeDouble', '2 beds'], ['completeUnknown', 'Bed type not known']] },
  { title: 'Stayover, partial or refused', note: 'Trash, towels and tidy; or a door check.', fields: [['partial', 'Partial service'], ['refused', 'Refused / Do Not Disturb']] },
  { title: 'Jacuzzi / hot tub rooms', note: 'Extra minutes on top.', fields: [['jacuzziCheckout', 'Check-out'], ['jacuzziStayoverEstimate', 'Stayover estimate'], ['jacuzziStayoverComplete', 'Complete stayover'], ['jacuzziStayoverPartial', 'Partial stayover']] },
  { title: 'Several floors', note: 'Per extra floor a housekeeper works on.', fields: [['floorPenalty', 'Extra minutes per floor']] },
];
const field = 'w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-800 focus:border-brand-400 focus:outline-none focus:ring-1 focus:ring-brand-300';

export function RoomTimes({ propertyId, shiftMinutes, allowanceMinutes }: { propertyId: string; shiftMinutes?: number; allowanceMinutes?: number }) {
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ['room-timing', propertyId],
    queryFn: () => api.get(`/properties/${propertyId}/tasks/timing`).then(r => r.data),
    enabled: !!propertyId,
  });
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [restBreaks, setRestBreaks] = useState(false);
  useEffect(() => {
    if (!data) return;
    setDraft(Object.fromEntries(Object.entries(data.settings).filter(([, v]) => typeof v === 'number').map(([k, v]) => [k, String(v)])));
    setRestBreaks(!!data.settings.restBreaks);
  }, [data]);

  const save = useMutation({
    mutationFn: () => api.put(`/properties/${propertyId}/tasks/timing`, { ...Object.fromEntries(Object.entries(draft).map(([k, v]) => [k, v === '' ? v : Number(v)])), restBreaks }).then(r => r.data),
    onSuccess: () => {
      toast.success('Cleaning times saved. Jobs made from now on use them.');
      ['room-timing', 'shift-capacity', 'weekly-plan'].forEach(k => qc.invalidateQueries({ queryKey: [k] }));
    },
    onError: e => toast.error(errorMessage(e, 'Could not save the cleaning times.')),
  });
  if (!data) return null;
  const limits: Record<string, [number, number, string]> = data.limits;
  const dirty = restBreaks !== !!data.settings.restBreaks || Object.entries(draft).some(([k, v]) => String(data.settings[k]) !== v);
  const active = (shiftMinutes ?? 480) - (allowanceMinutes ?? 60) - (restBreaks ? Number(draft.restBreakMinutes || 30) : 0);

  return (
    <details className="bg-white rounded-xl border border-slate-100 shadow-sm p-4 group">
      <summary className="cursor-pointer text-xs font-semibold text-slate-500 uppercase tracking-wide">Room-by-room cleaning times and shift budget</summary>
      <p className="mt-2 text-xs text-slate-500">
        Every job gets its minutes from these. Bed type comes from the room type; jacuzzi rooms are ticked in the room&apos;s window on the Rooms page.
        A housekeeper&apos;s shift holds <strong>{active} minutes</strong> of cleaning ({shiftMinutes ?? 480} paid minutes − {allowanceMinutes ?? 60} for huddle, cart prep and hallway time{restBreaks ? ` − ${draft.restBreakMinutes || 30} for paid rest breaks` : ''}).
        Lunch is unpaid and not counted.
      </p>
      <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {GROUPS.map(g => (
          <fieldset key={g.title} className="rounded-lg border border-slate-100 p-3">
            <legend className="px-1 text-xs font-semibold text-slate-700">{g.title}</legend>
            <p className="mb-2 text-[11px] text-slate-500">{g.note}</p>
            <div className="space-y-2">
              {g.fields.map(([k, label]) => (
                <label key={k} className="flex items-center justify-between gap-3 text-xs text-slate-600">
                  <span>{label}</span>
                  <span className="flex items-center gap-1">
                    <input inputMode="numeric" aria-label={`${g.title}: ${label} (minutes)`} className={field + ' !w-16 text-right'} value={draft[k] ?? ''}
                      onChange={e => setDraft(d => ({ ...d, [k]: e.target.value.replace(/\D/g, '') }))} title={limits[k] ? `${limits[k][0]} to ${limits[k][1]} minutes` : undefined} />
                    <span className="text-slate-400">min</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        ))}
        <fieldset className="rounded-lg border border-slate-100 p-3">
          <legend className="px-1 text-xs font-semibold text-slate-700">Paid rest breaks</legend>
          <label className="flex items-start gap-2 text-xs text-slate-600">
            <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-slate-300" checked={restBreaks} onChange={e => setRestBreaks(e.target.checked)} />
            <span>Take two 15-minute paid rest breaks out of the cleaning time ({draft.restBreakMinutes || 30} min in all).</span>
          </label>
        </fieldset>
      </div>
      <div className="mt-3 flex items-center gap-3">
        <button onClick={() => save.mutate()} disabled={!dirty || save.isPending} className="flex items-center gap-1.5 rounded-lg border border-brand-200 bg-brand-50 px-3 py-1.5 text-xs font-medium text-brand-700 hover:bg-brand-100 disabled:opacity-50">
          <Save className="h-3.5 w-3.5" /> {save.isPending ? 'Saving…' : 'Save cleaning times'}
        </button>
        <span className="text-xs text-slate-500">Jobs already on the board keep the time they were made with.</span>
      </div>
    </details>
  );
}
