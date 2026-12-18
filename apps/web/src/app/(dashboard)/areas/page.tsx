'use client';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuthStore } from '@/store/auth';
import { api, errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { Building2, Clock, Pencil, Trash2, X } from 'lucide-react';

const CATEGORIES = [
  'LOBBY', 'RECEPTION', 'HALLWAY', 'STAIRCASE', 'ELEVATOR', 'PUBLIC_RESTROOM', 'RESTAURANT', 'BREAKFAST_ROOM', 'CONFERENCE_ROOM',
  'MEETING_ROOM', 'FITNESS_CENTER', 'POOL_AREA', 'EMPLOYEE_AREA', 'LAUNDRY', 'STORAGE', 'PARKING', 'OUTDOOR', 'OTHER',
];
const WEEKLY = [['', 'As needed (no weekly goal)'], ['1', 'Once a week'], ['2', '2 times a week'], ['3', '3 times a week'], ['4', '4 times a week'], ['5', '5 times a week'], ['6', '6 times a week'], ['7', 'Every day'], ['14', 'Twice a day'], ['21', 'Three times a day']] as const;
const input = 'w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500';
const freqLabel = (n?: number | null) => (n ? (n === 1 ? 'Once a week' : n === 7 ? 'Every day' : `${n}× a week`) : 'As needed');
const pretty = (c: string) => c.replace(/_/g, ' ').toLowerCase().replace(/^\w/, ch => ch.toUpperCase());

const AREA_ICONS: Record<string, string> = {
  LOBBY: '🏛️', RECEPTION: '🛎️', HALLWAY: '🚪', STAIRCASE: '🏃', ELEVATOR: '🛗',
  PUBLIC_RESTROOM: '🚻', RESTAURANT: '🍽️', BREAKFAST_ROOM: '🥐', CONFERENCE_ROOM: '📊',
  FITNESS_CENTER: '💪', POOL_AREA: '🏊', EMPLOYEE_AREA: '👔', LAUNDRY: '🧺',
  STORAGE: '📦', PARKING: '🅿️', OUTDOOR: '🌿', MEETING_ROOM: '🗓️', OTHER: '🏢',
};

export default function AreasPage() {
  const user = useAuthStore(s => s.user);
  const propertyId = user?.propertyId;
  const qc = useQueryClient();
  const [editing, setEditing] = useState<any | 'new' | null>(null);
  const [deleting, setDeleting] = useState<any | null>(null);

  const { data: areas = [], isLoading, isError, error, refetch } = useQuery({
    queryKey: ['areas', propertyId],
    queryFn: () => api.get(`/properties/${propertyId}/areas`).then(r => r.data),
    enabled: !!propertyId,
    refetchInterval: 60_000,
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/properties/${propertyId}/areas/${id}`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['areas'] }); toast.success('Area deleted'); setDeleting(null); },
    onError: e => { toast.error(errorMessage(e, 'Could not delete the area.')); setDeleting(null); },
  });

  const byCategory = areas.reduce((acc: any, area: any) => {
    const cat = area.category;
    if (!acc[cat]) acc[cat] = [];
    acc[cat].push(area);
    return acc;
  }, {});

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Public Areas</h1>
          <p className="text-slate-500 text-sm mt-0.5">{areas.length} areas configured</p>
        </div>
        <button onClick={() => setEditing('new')} disabled={!propertyId} className="px-4 py-2 bg-brand-600 hover:bg-brand-700 disabled:opacity-60 text-white text-sm font-medium rounded-lg transition">
          + Add Area
        </button>
      </div>

      {isError && (
        <div className="rounded-xl border border-red-100 bg-red-50 p-4 text-sm text-red-700">
          {errorMessage(error, 'Could not load the areas.')} <button onClick={() => refetch()} className="ml-2 font-medium underline">Try again</button>
        </div>
      )}

      {isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {[...Array(6)].map((_, i) => <div key={i} className="h-24 bg-slate-100 rounded-xl animate-pulse" />)}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {areas.map((area: any) => {
            const activeTasks = area.tasks?.filter((t: any) => !['COMPLETED', 'CANCELLED'].includes(t.status)) ?? [];
            const hasUrgent = activeTasks.some((t: any) => t.priority === 'URGENT');

            return (
              <div key={area.id} className={cn('bg-white rounded-xl border shadow-sm p-4 hover:shadow-md transition', hasUrgent ? 'border-red-200' : 'border-slate-100')}>
                <div className="flex items-start gap-3">
                  <div className="text-2xl leading-none pt-0.5">{AREA_ICONS[area.category] || '🏢'}</div>
                  <div className="flex-1 min-w-0">
                    <div className="font-semibold text-slate-800 text-sm truncate" title={area.name}>{area.name}</div>
                    <div className="text-xs text-slate-400 mt-0.5">{pretty(area.category)}</div>
                  </div>
                  <div className="flex items-center gap-0.5 -mr-1.5 -mt-1">
                    <button onClick={() => setEditing(area)} className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600" title="Edit area" aria-label={`Edit ${area.name}`}><Pencil className="h-3.5 w-3.5" /></button>
                    <button onClick={() => setDeleting(area)} className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600" title="Delete area" aria-label={`Delete ${area.name}`}><Trash2 className="h-3.5 w-3.5" /></button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 mt-3 text-xs text-slate-400">
                  <span className="flex items-center gap-1"><Clock className="w-3 h-3" />{freqLabel(area.timesPerWeek)}</span>
                  {area.floor?.name && <span>{area.floor.name}</span>}
                  {activeTasks.length > 0 && (
                    <span className={cn('px-2 py-0.5 rounded-full font-medium', hasUrgent ? 'bg-red-100 text-red-700' : 'bg-blue-100 text-blue-700')}>
                      {activeTasks.length} open task{activeTasks.length !== 1 ? 's' : ''}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {areas.length === 0 && !isLoading && !isError && (
        <div className="text-center py-16 text-slate-400">
          <Building2 className="w-10 h-10 mx-auto mb-3 opacity-30" />
          <p className="mb-3">No public areas configured</p>
          <button onClick={() => setEditing('new')} className="text-sm text-brand-600 hover:underline">Add your first area</button>
        </div>
      )}

      {editing && propertyId && <AreaModal propertyId={propertyId} area={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {deleting && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setDeleting(null)}>
          <div className="w-full max-w-sm space-y-4 rounded-xl bg-white p-5 shadow-xl" onClick={e => e.stopPropagation()}>
            <h2 className="font-semibold text-slate-900">Delete "{deleting.name}"?</h2>
            <p className="text-sm text-slate-600">This removes the area. Areas with cleaning or maintenance history cannot be deleted.</p>
            <div className="flex gap-2">
              <button onClick={() => setDeleting(null)} className="flex-1 rounded-lg border border-slate-200 py-2 text-sm text-slate-600">Keep it</button>
              <button disabled={remove.isPending} onClick={() => remove.mutate(deleting.id)} className="flex-1 rounded-lg bg-red-600 py-2 text-sm font-medium text-white disabled:opacity-60">{remove.isPending ? 'Deleting…' : 'Delete'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function AreaModal({ propertyId, area, onClose }: { propertyId: string; area: any | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState(area?.name ?? '');
  const [category, setCategory] = useState<string>(area?.category ?? 'LOBBY');
  const [frequency, setFrequency] = useState(area?.timesPerWeek ? String(area.timesPerWeek) : '');
  const [description, setDescription] = useState(area?.description ?? '');

  const valid = name.trim().length >= 2;

  const save = useMutation({
    mutationFn: () => {
      const body: any = { name: name.trim(), category, description: description.trim() || undefined };
      if (frequency) body.timesPerWeek = Number(frequency);
      else if (area) body.timesPerWeek = null;
      return area
        ? api.patch(`/properties/${propertyId}/areas/${area.id}`, body).then(r => r.data)
        : api.post(`/properties/${propertyId}/areas`, body).then(r => r.data);
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['areas'] }); toast.success(area ? 'Area updated' : 'Area added'); onClose(); },
    onError: e => toast.error(errorMessage(e, 'Could not save the area.')),
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <form className="w-full max-w-md space-y-4 rounded-xl bg-white p-5 shadow-xl" onClick={e => e.stopPropagation()}
        onSubmit={e => { e.preventDefault(); if (valid && !save.isPending) save.mutate(); }}>
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-slate-900">{area ? 'Edit area' : 'Add public area'}</h2>
          <button type="button" onClick={onClose} aria-label="Close"><X className="h-4 w-4 text-slate-400" /></button>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-500">Name *</label>
          <input value={name} onChange={e => setName(e.target.value)} maxLength={80} autoFocus placeholder="Main lobby" className={input} />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-500">Type</label>
          <select value={category} onChange={e => setCategory(e.target.value)} className={input}>{CATEGORIES.map(c => <option key={c} value={c}>{pretty(c)}</option>)}</select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-500">How many times a week does it need cleaning?</label>
          <select value={frequency} onChange={e => setFrequency(e.target.value)} className={input}>
            {WEEKLY.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
            {frequency && !WEEKLY.some(([v]) => v === frequency) && <option value={frequency}>{frequency} times a week</option>}
          </select>
          <p className="mt-1 text-xs text-slate-400">The dashboard will pop up when it is due and suggest a day when housekeeping has less to do.</p>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-500">Notes (optional)</label>
          <textarea value={description} onChange={e => setDescription(e.target.value)} rows={2} maxLength={500} className={input} />
        </div>
        {!valid && name && <p className="text-xs text-amber-700">Enter a name (at least 2 letters).</p>}
        <div className="flex gap-2">
          <button type="button" onClick={onClose} className="flex-1 rounded-lg border border-slate-200 py-2 text-sm text-slate-600">Cancel</button>
          <button type="submit" disabled={!valid || save.isPending} className="flex-1 rounded-lg bg-brand-600 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50">{save.isPending ? 'Saving…' : area ? 'Save changes' : 'Add area'}</button>
        </div>
      </form>
    </div>
  );
}
