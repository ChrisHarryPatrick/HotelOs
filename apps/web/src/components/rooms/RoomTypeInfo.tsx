'use client';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Save } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { BED_CHOICES, FEATURES, featureOf, featuresOfRoom } from '@/lib/room-types';
import { cn } from '@/lib/utils';

export function FeatureIcons({ room, className }: { room: any; className?: string }) {
  return (
    <>
      {featuresOfRoom(room).map(code => {
        const f = featureOf(code)!;
        return <f.icon key={code} className={cn('h-3 w-3 flex-shrink-0', className)} aria-label={f.label}><title>{f.label}</title></f.icon>;
      })}
    </>
  );
}

export function RoomTypeLine({ room }: { room: any }) {
  const t = room.roomType;
  if (!t) return <p className="text-xs text-slate-500">No room type on record.</p>;
  const feats = featuresOfRoom(room);
  return (
    <div className="text-sm">
      <div className="eyebrow mb-1">Room type</div>
      <div className="font-medium text-slate-800">{t.code} · {t.name}</div>
      <div className="text-xs text-slate-500">{t.bedConfiguration ? `${t.bedConfiguration} bed${t.bedConfiguration.startsWith('1') ? '' : 's'}` : 'Bed setup not recorded (standard times are used)'}</div>
      {feats.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {feats.map(code => { const f = featureOf(code)!; return (
            <span key={code} className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-700"><f.icon className="h-3 w-3" />{f.label}</span>
          ); })}
        </div>
      )}
    </div>
  );
}

export function RoomTypesPanel({ propertyId }: { propertyId: string }) {
  const { data = [] } = useQuery({
    queryKey: ['room-types', propertyId],
    queryFn: () => api.get(`/properties/${propertyId}/room-types`).then(r => r.data as any[]),
    enabled: !!propertyId,
  });
  return (
    <details className="card p-4">
      <summary className="cursor-pointer text-sm font-semibold">Room types, beds and features</summary>
      <p className="mt-2 text-xs text-slate-500">The bed setup sets how long a clean takes (one king bed, or two or more beds). Features show on the room tiles. A jacuzzi adds cleaning time. Changes apply to jobs made from now on.</p>
      <div className="mt-3 divide-y divide-line">
        {data.map(t => <TypeRow key={t.id} type={t} propertyId={propertyId} />)}
      </div>
    </details>
  );
}

function TypeRow({ type, propertyId }: { type: any; propertyId: string }) {
  const qc = useQueryClient();
  const [bed, setBed] = useState<string>(type.bedConfiguration ?? '');
  const [features, setFeatures] = useState<string[]>(type.features ?? []);
  const dirty = bed !== (type.bedConfiguration ?? '') || features.slice().sort().join() !== (type.features ?? []).slice().sort().join();
  const save = useMutation({
    mutationFn: () => api.patch(`/properties/${propertyId}/room-types/${type.id}`, { bedConfiguration: bed || null, features }).then(r => r.data),
    onSuccess: () => {
      toast.success(`${type.code} saved.`);
      ['room-types', 'floor-view', 'rooms', 'shift-capacity', 'room-jacuzzi'].forEach(k => qc.invalidateQueries({ queryKey: [k] }));
    },
    onError: e => toast.error(errorMessage(e, 'Could not save the room type.')),
  });
  return (
    <div className="grid gap-2 py-2.5 sm:grid-cols-[12rem_8rem_1fr_auto] sm:items-center">
      <div className="min-w-0">
        <div className="truncate text-sm font-medium">{type.code} · {type.name}</div>
        <div className="text-xs text-slate-500">{type.rooms} room{type.rooms === 1 ? '' : 's'}</div>
      </div>
      <select aria-label={`${type.code} bed setup`} className="rounded-lg border border-line bg-white px-2 py-1.5 text-sm" value={bed} onChange={e => setBed(e.target.value)}>
        <option value="">Bed not set</option>
        {BED_CHOICES.map(b => <option key={b} value={b}>{b}</option>)}
      </select>
      <div className="flex flex-wrap gap-x-3 gap-y-1">
        {FEATURES.map(f => (
          <label key={f.code} className="inline-flex items-center gap-1 text-xs text-slate-700">
            <input type="checkbox" className="h-3.5 w-3.5 rounded border-slate-300" checked={features.includes(f.code)}
              onChange={e => setFeatures(fs => (e.target.checked ? [...fs, f.code] : fs.filter(c => c !== f.code)))} />
            <f.icon className="h-3 w-3" />{f.label}
          </label>
        ))}
      </div>
      <button type="button" onClick={() => save.mutate()} disabled={!dirty || save.isPending} className="btn btn-secondary justify-self-start sm:justify-self-end">
        <Save className="h-3.5 w-3.5" />{save.isPending ? 'Saving…' : 'Save'}
      </button>
    </div>
  );
}
