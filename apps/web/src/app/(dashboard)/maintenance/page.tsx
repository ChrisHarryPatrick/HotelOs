'use client';
import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, Camera, Plus, Wrench, X, Trash2, CheckSquare } from 'lucide-react';
import { ConfirmDelete } from '@/components/ui/ConfirmDelete';
import { useAuthStore } from '@/store/auth';
import { api, errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { AuthImage } from '@/components/staff/AuthImage';
import { PhotoPicker } from '@/components/staff/PhotoPicker';
import { PRIORITY_STYLE, Pill, STATUS_STYLE, dateTimeOf, label, statusText } from '@/components/staff/ui';

const PRIORITIES = ['URGENT', 'HIGH', 'NORMAL', 'LOW'];
const STATUSES = ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'RESOLVED', 'CLOSED', 'ESCALATED'];
const FILTERS = [['active', 'Needs attention'], ['approval', 'Awaiting approval'], ['done', 'Approved'], ['all', 'All']] as const;
const ACTIVE = ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'ESCALATED', 'RESOLVED'];
const input = 'w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500';

export default function MaintenancePage() {
  const propertyId = useAuthStore(s => s.user?.propertyId);
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>('active');
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const base = `/properties/${propertyId}/maintenance`;
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [deleting, setDeleting] = useState<any[] | null>(null);
  const qc = useQueryClient();
  const remove = useMutation({
    mutationFn: (ids: string[]) => api.post(`${base}/delete-many`, { ids }).then(r => r.data),
    onSuccess: (res: { deleted: number }) => {
      setDeleting(null); setOpenId(null); setSelected([]); setSelecting(false);
      toast.success(`${res.deleted} work order${res.deleted === 1 ? '' : 's'} deleted`);
      for (const key of ['maintenance', 'dashboard-summary', 'notifications']) qc.invalidateQueries({ queryKey: [key] });
    },
    onError: e => toast.error(errorMessage(e, 'Could not delete.')),
  });

  const { data: reports = [], isLoading, isError, error, refetch } = useQuery({
    queryKey: ['maintenance', propertyId],
    queryFn: () => api.get(base).then(r => r.data),
    enabled: !!propertyId,
    refetchInterval: 60_000,
  });
  const { data: techs = [] } = useQuery({
    queryKey: ['maintenance-techs', propertyId],
    queryFn: () => api.get(`${base}/technicians`).then(r => r.data),
    enabled: !!propertyId,
  });

  // Guest damage is followed up separately from wear and tear, so each has its own list
  const [kind, setKind] = useState<'repair' | 'damage'>('repair');
  const scoped = useMemo(() => reports.filter((r: any) => !!r.isGuestDamage === (kind === 'damage')), [reports, kind]);
  const openCount = (damage: boolean) => reports.filter((r: any) => !!r.isGuestDamage === damage && ACTIVE.includes(r.status)).length;
  const shown = useMemo(() => scoped.filter((r: any) =>
    filter === 'all' ? true : filter === 'approval' ? r.status === 'RESOLVED' : filter === 'active' ? ACTIVE.includes(r.status) : r.status === 'CLOSED'), [scoped, filter]);
  const approvalCount = scoped.filter((r: any) => r.status === 'RESOLVED').length;
  const waiting = scoped.filter((r: any) => r.status === 'OPEN').length;
  const activeCount = scoped.filter((r: any) => ACTIVE.includes(r.status)).length;
  // Only what is on screen can be deleted, so a hidden tick from another tab is never swept up
  const picked = shown.filter((r: any) => selected.includes(r.id));
  const pick = (id: string) => setSelected(ids => ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id]);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Maintenance</h1>
          <p className="mt-0.5 text-sm text-slate-500">{activeCount} open · {approvalCount} awaiting your approval · {waiting} not assigned yet</p>
        </div>
        <button onClick={() => setCreating(true)} className="flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-700"><Plus className="h-4 w-4" />New work order</button>
      </div>

      {!isLoading && techs.length === 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          No maintenance employee exists yet. Add one under Employees (department: Maintenance), then create their login there. They will see the jobs you assign here.
        </div>
      )}

      <div className="flex gap-2 border-b border-slate-200" role="tablist">
        {([['repair', 'Repairs'], ['damage', 'Guest damage']] as const).map(([v, text]) => (
          <button key={v} role="tab" aria-selected={kind === v} onClick={() => setKind(v)} className={cn('-mb-px flex items-center gap-2 border-b-2 px-4 py-2 text-sm font-semibold', kind === v ? (v === 'damage' ? 'border-rose-600 text-rose-700' : 'border-brand-600 text-brand-700') : 'border-transparent text-slate-500 hover:text-slate-700')}>
            {text}
            {openCount(v === 'damage') > 0 && <span className={cn('rounded-full px-1.5 text-xs leading-5', v === 'damage' ? 'bg-rose-100 text-rose-700' : 'bg-slate-200 text-slate-600')}>{openCount(v === 'damage')}</span>}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex w-fit gap-1 rounded-lg bg-slate-100 p-1">
          {FILTERS.map(([v, text]) => (
            <button key={v} onClick={() => setFilter(v)} className={cn('rounded-md px-4 py-1.5 text-sm font-medium transition', filter === v ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700')}>{text}{v === 'approval' && approvalCount > 0 && <span className="ml-1.5 rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-white">{approvalCount}</span>}</button>
          ))}
        </div>
        <button onClick={() => { setSelecting(v => !v); setSelected([]); }} aria-pressed={selecting} className={cn('flex items-center gap-2 rounded-lg border px-4 py-1.5 text-sm font-medium', selecting ? 'border-slate-800 bg-slate-800 text-white' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50')}>
          <CheckSquare className="h-4 w-4" />{selecting ? 'Done selecting' : 'Select'}
        </button>
      </div>

      {selecting && (
        <div className="sticky top-2 z-30 flex flex-wrap items-center gap-3 rounded-xl border border-brand-200 bg-brand-50 px-4 py-2.5 text-sm shadow-sm">
          <span className="font-medium text-slate-800">{picked.length} selected</span>
          <button onClick={() => setSelected(picked.length === shown.length ? [] : shown.map((r: any) => r.id))} disabled={!shown.length} className="font-medium text-brand-700 hover:underline disabled:opacity-50">
            {picked.length && picked.length === shown.length ? 'Clear selection' : `Select all (${shown.length})`}
          </button>
          <button onClick={() => setDeleting(picked)} disabled={!picked.length} className="ml-auto flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 font-medium text-white hover:bg-red-700 disabled:opacity-40">
            <Trash2 className="h-4 w-4" />Delete
          </button>
        </div>
      )}

      {isLoading ? (
        <div className="space-y-3">{[...Array(4)].map((_, i) => <div key={i} className="h-20 animate-pulse rounded-xl bg-slate-100" />)}</div>
      ) : isError ? (
        <div className="rounded-xl border border-red-100 bg-red-50 p-4 text-sm text-red-700">{errorMessage(error, 'Could not load maintenance reports.')} <button className="underline" onClick={() => refetch()}>Try again</button></div>
      ) : (
        <div className="divide-y divide-slate-50 rounded-xl border border-slate-100 bg-white shadow-sm">
          {shown.map((r: any) => (
            <button key={r.id} onClick={() => selecting ? pick(r.id) : setOpenId(r.id)} aria-pressed={selecting ? selected.includes(r.id) : undefined}
              className={cn('flex w-full items-start gap-4 p-4 text-left transition hover:bg-slate-50', selecting && selected.includes(r.id) && 'bg-brand-50')}>
              {selecting && <input type="checkbox" readOnly tabIndex={-1} aria-hidden checked={selected.includes(r.id)} className="pointer-events-none mt-2.5 h-4 w-4 flex-shrink-0" />}
              <div className={cn('mt-0.5 flex-shrink-0 rounded-lg p-2', STATUS_STYLE[r.status])}><Wrench className="h-4 w-4" /></div>
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-slate-800">{r.room ? `Room ${r.room.number}` : r.area?.name} · {r.title}</span>
                      {r.priority === 'URGENT' && <AlertTriangle className="h-3.5 w-3.5 text-red-500" />}
                    </div>
                    <div className="mt-0.5 line-clamp-1 text-xs text-slate-500">{r.description}</div>
                  </div>
                  <Pill className={cn('flex-shrink-0', STATUS_STYLE[r.status])}>{statusText(r.status)}</Pill>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
                  <span>From {r.reportedBy.name}</span>
                  <span>{r.assignedTechnician ? `→ ${r.assignedTechnician.firstName} ${r.assignedTechnician.lastName}` : 'Not assigned'}</span>
                  <Pill className={PRIORITY_STYLE[r.priority]}>{label(r.priority)}</Pill>
                  {r.photos.length > 0 && <span className="flex items-center gap-1"><Camera className="h-3 w-3" />{r.photos.length}</span>}
                  <span>{dateTimeOf(r.createdAt)}</span>
                </div>
              </div>
            </button>
          ))}
          {shown.length === 0 && (
            <div className="py-16 text-center text-slate-400">
              <Wrench className="mx-auto mb-3 h-10 w-10 opacity-30" />
              <p>{filter === 'active' ? (kind === 'damage' ? 'No guest damage waiting' : 'Nothing needs attention') : filter === 'approval' ? 'Nothing is waiting for your approval' : 'No maintenance reports'}</p>
            </div>
          )}
        </div>
      )}

      {creating && propertyId && <CreateModal base={base} techs={techs} damage={kind === 'damage'} onClose={() => setCreating(false)} />}
      {openId && propertyId && <DetailModal id={openId} base={base} propertyId={propertyId} techs={techs} onClose={() => setOpenId(null)} onDelete={r => setDeleting([r])} />}
      {deleting && (
        <ConfirmDelete title={deleting.length === 1 ? 'Delete this work order?' : `Delete ${deleting.length} work orders?`} busy={remove.isPending}
          onCancel={() => setDeleting(null)} onConfirm={() => remove.mutate(deleting.map(r => r.id))}>
          {deleting.length === 1 && <p className="font-medium text-slate-800">{deleting[0].room ? `Room ${deleting[0].room.number}` : deleting[0].area?.name} · {deleting[0].title}</p>}
          {deleting.some(r => r.status === 'IN_PROGRESS') && <p className="text-amber-700">A technician is working on {deleting.length === 1 ? 'it' : 'some of these'} right now.</p>}
          {deleting.some(r => r.photos.length) && <p>The photos are deleted too.</p>}
          <p>This can&apos;t be undone. The Activity Log keeps a note of what each one said.</p>
        </ConfirmDelete>
      )}
    </div>
  );
}

function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/40 p-4" onClick={onClose}>
      <div className={cn('my-auto w-full space-y-4 rounded-xl bg-white p-5 shadow-xl', wide ? 'max-w-2xl' : 'max-w-md')} onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between"><h2 className="font-semibold text-slate-900">{title}</h2><button onClick={onClose} aria-label="Close"><X className="h-4 w-4 text-slate-400" /></button></div>
        {children}
      </div>
    </div>
  );
}

function CreateModal({ base, techs, damage, onClose }: { base: string; techs: any[]; damage: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [where, setWhere] = useState<'room' | 'area'>('room');
  const [roomId, setRoomId] = useState('');
  const [areaId, setAreaId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState('NORMAL');
  const [tech, setTech] = useState('');
  const [blocks, setBlocks] = useState(false);
  const [guestDamage, setGuestDamage] = useState(damage);
  const [photos, setPhotos] = useState<File[]>([]);
  const loc = useQuery({ queryKey: ['maintenance-locations', base], queryFn: () => api.get(`${base}/locations`).then(r => r.data), staleTime: 5 * 60_000 });

  const save = useMutation({
    mutationFn: () => {
      const fd = new FormData();
      fd.append('title', title.trim()); fd.append('description', description.trim()); fd.append('priority', priority);
      fd.append('affectsRoomStatus', String(where === 'room' && blocks));
      fd.append('isGuestDamage', String(guestDamage));
      if (where === 'room') fd.append('roomId', roomId); else fd.append('areaId', areaId);
      if (tech) fd.append('assignedTechnicianId', tech);
      photos.forEach(f => fd.append('photos', f));
      return api.post(base, fd, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120_000 }).then(r => r.data);
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['maintenance'] }); toast.success(tech ? 'Work order created and assigned' : 'Work order created'); onClose(); },
    onError: e => toast.error(errorMessage(e, 'Could not create the work order.')),
  });
  const valid = (where === 'room' ? !!roomId : !!areaId) && title.trim().length >= 3;

  return (
    <Modal title="New work order" onClose={onClose}>
      <form className="space-y-3" onSubmit={e => { e.preventDefault(); if (valid && !save.isPending) save.mutate(); }}>
        <div className="flex gap-2">
          {(['room', 'area'] as const).map(w => <button type="button" key={w} onClick={() => setWhere(w)} className={cn('flex-1 rounded-lg py-1.5 text-sm font-medium', where === w ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-600')}>{w === 'room' ? 'Room' : 'Public area'}</button>)}
        </div>
        {where === 'room'
          ? <select value={roomId} onChange={e => setRoomId(e.target.value)} className={input} aria-label="Room"><option value="">Choose a room…</option>{loc.data?.rooms.map((r: any) => <option key={r.id} value={r.id}>Room {r.number}</option>)}</select>
          : <select value={areaId} onChange={e => setAreaId(e.target.value)} className={input} aria-label="Area"><option value="">Choose an area…</option>{loc.data?.areas.map((a: any) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>}
        <input value={title} onChange={e => setTitle(e.target.value)} maxLength={120} placeholder="Short title, e.g. Bathroom sink leaking" className={input} />
        <textarea value={description} onChange={e => setDescription(e.target.value)} maxLength={2000} rows={3} placeholder="Details for the technician (optional)" className={input} />
        <div className="grid grid-cols-2 gap-3">
          <div><label className="mb-1 block text-xs font-medium text-slate-500">Priority</label><select value={priority} onChange={e => setPriority(e.target.value)} className={input}>{PRIORITIES.map(p => <option key={p} value={p}>{label(p)}</option>)}</select></div>
          <div><label className="mb-1 block text-xs font-medium text-slate-500">Assign to</label><select value={tech} onChange={e => setTech(e.target.value)} className={input}><option value="">Not yet</option>{techs.map((t: any) => <option key={t.id} value={t.id}>{t.firstName} {t.lastName}</option>)}</select></div>
        </div>
        {where === 'room' && <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={blocks} onChange={e => setBlocks(e.target.checked)} />Flag: room should not be sold until fixed</label>}
        <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={guestDamage} onChange={e => setGuestDamage(e.target.checked)} />Damage caused by a guest</label>
        <div><div className="mb-1.5 text-xs font-medium text-slate-500">Photos</div><PhotoPicker files={photos} onChange={setPhotos} disabled={save.isPending} /></div>
        <button type="submit" disabled={!valid || save.isPending} className="w-full rounded-lg bg-brand-600 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50">{save.isPending ? 'Saving…' : 'Create work order'}</button>
      </form>
    </Modal>
  );
}

function EditForm({ r, base, busy, onSave, onCancel }: { r: any; base: string; busy: boolean; onSave: (body: any) => void; onCancel: () => void }) {
  const [where, setWhere] = useState<'room' | 'area'>(r.area ? 'area' : 'room');
  const [roomId, setRoomId] = useState<string>(r.room?.id ?? '');
  const [areaId, setAreaId] = useState<string>(r.area?.id ?? '');
  const [title, setTitle] = useState<string>(r.title);
  const [description, setDescription] = useState<string>(r.description ?? '');
  const [blocks, setBlocks] = useState<boolean>(!!r.affectsRoomStatus);
  const loc = useQuery({ queryKey: ['maintenance-locations', base], queryFn: () => api.get(`${base}/locations`).then(res => res.data), staleTime: 5 * 60_000 });
  const valid = (where === 'room' ? !!roomId : !!areaId) && title.trim().length >= 3;

  return (
    <form className="space-y-3 rounded-xl border border-slate-200 p-4" onSubmit={e => {
      e.preventDefault();
      if (valid && !busy) onSave({ title: title.trim(), description: description.trim(), ...(where === 'room' ? { roomId, affectsRoomStatus: blocks } : { areaId }) });
    }}>
      <div className="flex gap-2">
        {(['room', 'area'] as const).map(w => <button type="button" key={w} onClick={() => setWhere(w)} className={cn('flex-1 rounded-lg py-1.5 text-sm font-medium', where === w ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-600')}>{w === 'room' ? 'Room' : 'Public area'}</button>)}
      </div>
      {where === 'room'
        ? <select value={roomId} onChange={e => setRoomId(e.target.value)} className={input} aria-label="Room"><option value="">Choose a room…</option>{loc.data?.rooms.map((x: any) => <option key={x.id} value={x.id}>Room {x.number}</option>)}</select>
        : <select value={areaId} onChange={e => setAreaId(e.target.value)} className={input} aria-label="Area"><option value="">Choose an area…</option>{loc.data?.areas.map((x: any) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>}
      <input value={title} onChange={e => setTitle(e.target.value)} maxLength={120} aria-label="Title" className={input} />
      <textarea value={description} onChange={e => setDescription(e.target.value)} maxLength={2000} rows={3} aria-label="Details" placeholder="Details for the technician (optional)" className={input} />
      {where === 'room' && <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={blocks} onChange={e => setBlocks(e.target.checked)} />Flag: room should not be sold until fixed</label>}
      <div className="flex gap-2">
        <button type="button" onClick={onCancel} className="flex-1 rounded-lg border border-slate-200 py-2 text-sm text-slate-600">Cancel</button>
        <button type="submit" disabled={!valid || busy} className="flex-1 rounded-lg bg-brand-600 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50">{busy ? 'Saving…' : 'Save changes'}</button>
      </div>
    </form>
  );
}

function DetailModal({ id, base, propertyId, techs, onClose, onDelete }: { id: string; base: string; propertyId: string; techs: any[]; onClose: () => void; onDelete: (report: any) => void }) {
  const qc = useQueryClient();
  const [adding, setAdding] = useState<File[]>([]);
  const [editing, setEditing] = useState(false);
  const q = useQuery({ queryKey: ['maintenance-one', id], queryFn: () => api.get(`${base}/${id}`).then(r => r.data) });
  const done = () => { qc.invalidateQueries({ queryKey: ['notifications'] }); qc.invalidateQueries({ queryKey: ['maintenance'] }); qc.invalidateQueries({ queryKey: ['maintenance-one', id] }); };

  const patch = useMutation({
    mutationFn: (body: any) => api.patch(`${base}/${id}`, body).then(r => r.data),
    onSuccess: () => { toast.success('Saved'); done(); },
    onError: e => toast.error(errorMessage(e)),
  });
  const [sendBackNote, setSendBackNote] = useState('');
  const [sendingBack, setSendingBack] = useState(false);
  const approve = useMutation({
    mutationFn: () => api.post(`${base}/${id}/approve`).then(r => r.data),
    onSuccess: () => { toast.success('Approved and closed'); done(); { qc.invalidateQueries({ queryKey: ['dashboard-summary'] }); qc.invalidateQueries({ queryKey: ['notifications'] }); }; },
    onError: e => toast.error(errorMessage(e)),
  });
  const sendBack = useMutation({
    mutationFn: () => api.post(`${base}/${id}/send-back`, { notes: sendBackNote.trim() }).then(r => r.data),
    onSuccess: () => { toast.success('Sent back to the technician'); setSendingBack(false); setSendBackNote(''); done(); { qc.invalidateQueries({ queryKey: ['dashboard-summary'] }); qc.invalidateQueries({ queryKey: ['notifications'] }); }; },
    onError: e => toast.error(errorMessage(e)),
  });
  const upload = useMutation({
    mutationFn: () => { const fd = new FormData(); adding.forEach(f => fd.append('photos', f)); return api.post(`${base}/${id}/photos`, fd, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120_000 }).then(r => r.data); },
    onSuccess: () => { toast.success('Photos added'); setAdding([]); done(); },
    onError: e => toast.error(errorMessage(e)),
  });

  const r = q.data;
  const photoUrl = (pid: string) => `${base}/${id}/photos/${pid}`;
  return (
    <Modal title={r ? `${r.room ? `Room ${r.room.number}` : r.area?.name} · ${r.title}` : 'Work order'} onClose={onClose} wide>
      {q.isLoading && <div className="h-40 animate-pulse rounded-lg bg-slate-100" />}
      {q.isError && <p className="text-sm text-red-600">{errorMessage(q.error)}</p>}
      {r && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2"><Pill className={STATUS_STYLE[r.status]}>{statusText(r.status)}</Pill><Pill className={PRIORITY_STYLE[r.priority]}>{label(r.priority)}</Pill>{r.affectsRoomStatus && <Pill className="bg-red-50 text-red-700">Room blocked</Pill>}{r.isGuestDamage && <Pill className="bg-rose-600 text-white">Guest damage</Pill>}
            <button disabled={patch.isPending} onClick={() => patch.mutate({ isGuestDamage: !r.isGuestDamage })} className="ml-auto text-xs font-medium text-slate-500 underline hover:text-slate-700">{r.isGuestDamage ? 'Not guest damage: move to Repairs' : 'Mark as guest damage'}</button></div>
          {editing ? <EditForm r={r} base={base} busy={patch.isPending} onCancel={() => setEditing(false)} onSave={body => patch.mutate(body, { onSuccess: () => setEditing(false) })} /> : (<>
            {r.description && <p className="whitespace-pre-wrap text-sm text-slate-700">{r.description}</p>}
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-slate-400">Reported by {r.reportedBy.name} ({r.reportedBy.role}) · {dateTimeOf(r.createdAt)}</p>
              <button onClick={() => setEditing(true)} className="flex-shrink-0 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">Edit work order</button>
            </div>
          </>)}

          <div className="grid grid-cols-3 gap-3">
            <div><label className="mb-1 block text-xs font-medium text-slate-500">Assigned to</label>
              <select value={r.assignedTechnicianId ?? ''} disabled={patch.isPending} onChange={e => patch.mutate({ assignedTechnicianId: e.target.value || null })} className={input}>
                <option value="">Not assigned</option>{techs.map((t: any) => <option key={t.id} value={t.id}>{t.firstName} {t.lastName}</option>)}
              </select></div>
            <div><label className="mb-1 block text-xs font-medium text-slate-500">Status</label>
              <select value={r.status} disabled={patch.isPending} onChange={e => patch.mutate({ status: e.target.value })} className={input}>{STATUSES.map(s => <option key={s} value={s}>{statusText(s)}</option>)}</select></div>
            <div><label className="mb-1 block text-xs font-medium text-slate-500">Priority</label>
              <select value={r.priority} disabled={patch.isPending} onChange={e => patch.mutate({ priority: e.target.value })} className={input}>{PRIORITIES.map(p => <option key={p} value={p}>{label(p)}</option>)}</select></div>
          </div>

          <div>
            <div className="mb-2 text-sm font-medium text-slate-700">Photos ({r.photos.length})</div>
            {r.photos.length > 0 && (
              <div className="mb-3 grid grid-cols-4 gap-2">
                {r.photos.map((p: any) => (
                  <div key={p.id}>
                    <AuthImage zoomable url={photoUrl(p.id)} alt="Maintenance photo" className="aspect-square w-full rounded-lg object-cover" />
                    <div className="mt-0.5 text-center text-[10px] text-slate-400">{p.stage === 'RESOLUTION' ? 'After the fix' : 'Problem'}</div>
                  </div>
                ))}
              </div>
            )}
            <PhotoPicker files={adding} onChange={setAdding} disabled={upload.isPending} />
            {adding.length > 0 && <button onClick={() => upload.mutate()} disabled={upload.isPending} className="mt-2 rounded-lg bg-brand-600 px-4 py-1.5 text-sm font-medium text-white disabled:opacity-60">{upload.isPending ? 'Uploading…' : `Upload ${adding.length} photo${adding.length > 1 ? 's' : ''}`}</button>}
          </div>

          {r.status === 'RESOLVED' && (
            <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
              <div className="text-sm font-semibold text-amber-900">Finished work waiting for your approval</div>
              {r.resolutionNotes && <p className="whitespace-pre-wrap text-sm text-amber-900"><span className="font-medium">What was done: </span>{r.resolutionNotes}</p>}
              <p className="text-xs text-amber-800">Check the photos above, then approve it or send it back with what is still wrong.</p>
              {sendingBack ? (
                <div className="space-y-2">
                  <textarea value={sendBackNote} onChange={e => setSendBackNote(e.target.value)} rows={2} maxLength={2000} placeholder="What still needs to be done?" className={input} />
                  <div className="flex gap-2">
                    <button onClick={() => setSendingBack(false)} className="flex-1 rounded-lg border border-slate-200 bg-white py-2 text-sm text-slate-600">Cancel</button>
                    <button disabled={sendBackNote.trim().length < 3 || sendBack.isPending} onClick={() => sendBack.mutate()} className="flex-1 rounded-lg bg-slate-800 py-2 text-sm font-medium text-white disabled:opacity-50">{sendBack.isPending ? 'Sending…' : 'Send back'}</button>
                  </div>
                </div>
              ) : (
                <div className="flex gap-2">
                  <button disabled={approve.isPending} onClick={() => approve.mutate()} className="flex-1 rounded-lg bg-green-600 py-2 text-sm font-medium text-white hover:bg-green-700 disabled:opacity-60">{approve.isPending ? 'Approving…' : 'Approve and close'}</button>
                  <button onClick={() => setSendingBack(true)} className="flex-1 rounded-lg border border-slate-300 bg-white py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Send back</button>
                </div>
              )}
            </div>
          )}
          {r.status === 'CLOSED' && (
            <div className="rounded-lg bg-green-50 p-3 text-sm text-green-900">
              <div className="font-medium">Approved{r.approvedAt ? ` · ${dateTimeOf(r.approvedAt)}` : ''}</div>
              {r.resolutionNotes && <p className="mt-1"><span className="font-medium">What was done: </span>{r.resolutionNotes}</p>}
            </div>
          )}
          {!['RESOLVED', 'CLOSED'].includes(r.status) && r.resolutionNotes && <div className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700"><span className="font-medium">Notes: </span>{r.resolutionNotes}</div>}

          <button onClick={() => onDelete(r)} className="flex w-full items-center justify-center gap-2 rounded-lg border border-red-200 py-2 text-sm font-medium text-red-600 hover:bg-red-50">
            <Trash2 className="h-4 w-4" />Delete work order
          </button>

          <div>
            <div className="mb-2 text-sm font-medium text-slate-700">History</div>
            <ul className="space-y-1.5 text-xs">
              {r.activity.map((a: any, i: number) => (
                <li key={i} className="flex justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2">
                  <span className="text-slate-600"><span className="font-medium">{label(a.action.replace('MAINTENANCE_', ''))}</span>{a.by ? ` · ${a.by}` : ''}{a.note ? ` - ${a.note}` : ''}</span>
                  <span className="flex-shrink-0 text-slate-400">{dateTimeOf(a.at)}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </Modal>
  );
}
