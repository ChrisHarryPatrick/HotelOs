'use client';
import { useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertOctagon, CheckCircle2, ChevronLeft, Play } from 'lucide-react';
import { LIVE_QUERY } from '@/lib/live';
import { submit, useOutbox } from '@/lib/outbox';
import { applyToJob } from '@/lib/pending';
import { api, errorMessage } from '@/lib/api';
import { useAuthStore } from '@/store/auth';
import { AuthImage } from '@/components/staff/AuthImage';
import { PhotoPicker } from '@/components/staff/PhotoPicker';
import { ErrorBox, Loading, Pill, PRIORITY_STYLE, STATUS_STYLE, dateTimeOf, label, statusText } from '@/components/staff/ui';

const ACTION_TEXT: Record<string, string> = {
  MAINTENANCE_CREATED: 'Reported', MAINTENANCE_ASSIGNED: 'Assigned', MAINTENANCE_UNASSIGNED: 'Unassigned', MAINTENANCE_STATUS_CHANGED: 'Status changed',
  MAINTENANCE_UPDATED: 'Updated', MAINTENANCE_PHOTOS_ADDED: 'Photos added', MAINTENANCE_STARTED: 'Started', MAINTENANCE_RESOLVED: 'Resolved', MAINTENANCE_ESCALATED: 'Escalated', MAINTENANCE_APPROVED: 'Approved by manager', MAINTENANCE_SENT_BACK: 'Sent back by manager',
};

export default function JobPage() {
  const { id } = useParams<{ id: string }>();
  const propertyId = useAuthStore(s => s.user?.propertyId);
  const qc = useQueryClient();
  const base = `/properties/${propertyId}/my/maintenance/jobs/${id}`;
  const [panel, setPanel] = useState<null | 'resolve' | 'escalate'>(null);
  const [notes, setNotes] = useState('');
  const [photos, setPhotos] = useState<File[]>([]);

  const q = useQuery({ queryKey: ['tech-job', propertyId, id], queryFn: () => api.get(base).then(r => r.data), enabled: !!propertyId, ...LIVE_QUERY });
  const after = () => { qc.invalidateQueries({ queryKey: ['tech-job'] }); qc.invalidateQueries({ queryKey: ['tech-jobs'] }); setPanel(null); setNotes(''); setPhotos([]); };

  const unsent = useOutbox();
  const where = () => (q.data?.room ? `room ${q.data.room.number}` : q.data?.area?.name ?? 'job');
  const said = (done: string) => ({ sent }: { sent: boolean }) => { toast.success(sent ? done : 'Saved. It will be sent when you are back on the wifi.'); after(); };
  const start = useMutation({
    mutationFn: () => submit({ label: `Start ${where()}`, method: 'patch', url: `${base}/start`, effect: { target: 'job', id, kind: 'start' } }),
    onSuccess: said('Job started'),
    onError: e => toast.error(errorMessage(e)),
  });
  const escalate = useMutation({
    mutationFn: () => submit({ label: `Can't finish ${where()}`, method: 'patch', url: `${base}/escalate`, json: { notes: notes.trim() }, effect: { target: 'job', id, kind: 'escalate' } }),
    onSuccess: said('Sent back to your manager'),
    onError: e => toast.error(errorMessage(e)),
  });
  const resolve = useMutation({
    mutationFn: () => submit({
      label: `Fixed ${where()}`, method: 'patch', url: `${base}/resolve`,
      form: [{ name: 'notes', value: notes.trim() }, ...photos.map(f => ({ name: 'photos', value: f as Blob, filename: f.name }))],
      effect: { target: 'job', id, kind: 'resolve', notes: notes.trim() },
    }),
    onSuccess: said('Marked as fixed'),
    onError: e => toast.error(errorMessage(e)),
  });

  const j = applyToJob(q.data, unsent);
  const open = j && ['ASSIGNED', 'IN_PROGRESS'].includes(j.status);
  const photoUrl = (pid: string) => `/properties/${propertyId}/maintenance/${id}/photos/${pid}`;
  const reportPhotos = j?.photos.filter((p: any) => p.stage === 'REPORT') ?? [];
  const lastEvent = j?.activity?.[j.activity.length - 1];
  const sentBack = lastEvent?.action === 'MAINTENANCE_SENT_BACK' ? lastEvent : null;
  const fixPhotos = j?.photos.filter((p: any) => p.stage === 'RESOLUTION') ?? [];
  const field = 'w-full rounded-lg border border-slate-200 p-3 text-base focus:outline-none focus:ring-2 focus:ring-brand-500';

  return (
    <div className="space-y-4">
      <Link href="/my-work" className="inline-flex items-center gap-1 text-sm text-slate-500"><ChevronLeft className="h-4 w-4" />All jobs</Link>
      {q.isLoading && <Loading rows={2} />}
      {q.isError && !q.data && <ErrorBox message={errorMessage(q.error, 'This job could not be loaded. It may no longer be assigned to you.')} onRetry={() => q.refetch()} />}

      {j && (
        <>
          <div className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-100">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-2xl font-bold text-slate-900">{j.room ? `Room ${j.room.number}` : j.area?.name}</div>
                {j.room?.floor && <div className="text-xs text-slate-400">{j.room.floor.name}</div>}
              </div>
              <div className="flex flex-col items-end gap-1">
                <Pill className={STATUS_STYLE[j.status]}>{statusText(j.status)}</Pill>
                <Pill className={PRIORITY_STYLE[j.priority]}>{label(j.priority)}</Pill>
              </div>
            </div>
            {j.waiting && <p className="mt-2 text-xs font-medium text-amber-700">Saved on this phone, waiting to send</p>}
            <h1 className="mt-3 text-base font-semibold text-slate-900">{j.title}</h1>
            {j.description && <p className="mt-1 whitespace-pre-wrap text-sm text-slate-600">{j.description}</p>}
            {j.isGuestDamage && <p className="mt-3 rounded-lg bg-rose-50 p-2 text-xs font-medium text-rose-700">Guest damage</p>}
            {j.affectsRoomStatus && <p className="mt-3 rounded-lg bg-red-50 p-2 text-xs font-medium text-red-700">Guests cannot use this room until it is fixed.</p>}
            <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
              <div><dt className="text-slate-400">Reported by</dt><dd className="font-medium text-slate-700">{j.reportedBy.name} ({j.reportedBy.role})</dd></div>
              <div><dt className="text-slate-400">When</dt><dd className="font-medium text-slate-700">{dateTimeOf(j.createdAt)}</dd></div>
            </dl>
          </div>

          <section>
            <h2 className="mb-2 text-sm font-semibold text-slate-700">Photos from the reporter ({reportPhotos.length})</h2>
            {reportPhotos.length === 0 ? <p className="text-sm text-slate-400">No photos were added.</p> : (
              <div className="grid grid-cols-2 gap-2">
                {reportPhotos.map((p: any) => <AuthImage key={p.id} zoomable url={photoUrl(p.id)} alt="Reported problem" className="aspect-square w-full rounded-xl object-cover" />)}
              </div>
            )}
          </section>

          {sentBack && ['ASSIGNED', 'IN_PROGRESS'].includes(j.status) && (
            <section className="rounded-xl border border-amber-200 bg-amber-50 p-4">
              <h2 className="text-sm font-semibold text-amber-900">Your manager sent this back</h2>
              <p className="mt-1 whitespace-pre-wrap text-sm text-amber-900">{sentBack.note}</p>
            </section>
          )}

          {j.status === 'RESOLVED' || j.status === 'CLOSED' ? (
            <section className="rounded-xl bg-green-50 p-4">
              <h2 className="text-sm font-semibold text-green-800">What was done</h2>
              <p className="mt-0.5 text-xs font-medium text-green-700">{j.status === 'CLOSED' ? 'Approved by your manager.' : 'Waiting for your manager to approve it.'}</p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-green-900">{j.resolutionNotes}</p>
              {fixPhotos.length > 0 && <div className="mt-3 grid grid-cols-3 gap-2">{fixPhotos.map((p: any) => <AuthImage key={p.id} zoomable url={photoUrl(p.id)} alt="After the fix" className="aspect-square w-full rounded-lg object-cover" />)}</div>}
            </section>
          ) : null}

          {open && panel === null && (
            <div className="space-y-2">
              {j.status === 'ASSIGNED' && (
                <button disabled={start.isPending} onClick={() => start.mutate()} className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 py-3.5 text-base font-semibold text-white disabled:opacity-60"><Play className="h-4 w-4" />{start.isPending ? 'Starting…' : 'Start job'}</button>
              )}
              <button onClick={() => setPanel('resolve')} className="flex w-full items-center justify-center gap-2 rounded-xl bg-green-600 py-3.5 text-base font-semibold text-white"><CheckCircle2 className="h-4 w-4" />Mark as fixed</button>
              <button onClick={() => setPanel('escalate')} className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white py-3 text-sm font-medium text-slate-600"><AlertOctagon className="h-4 w-4" />I can't finish this</button>
            </div>
          )}

          {open && panel === 'resolve' && (
            <form className="space-y-3 rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-100" onSubmit={e => { e.preventDefault(); if (notes.trim().length >= 3 && !resolve.isPending) resolve.mutate(); }}>
              <h2 className="font-semibold text-slate-900">What did you do?</h2>
              <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={4} maxLength={2000} placeholder="Replaced the faucet washer, tested for leaks." className={field} />
              <div><div className="mb-1.5 text-sm text-slate-600">Photo of the finished work (optional)</div><PhotoPicker files={photos} onChange={setPhotos} disabled={resolve.isPending} /></div>
              <div className="flex gap-2">
                <button type="button" onClick={() => setPanel(null)} className="flex-1 rounded-lg border border-slate-200 py-3 text-sm font-medium text-slate-600">Back</button>
                <button type="submit" disabled={notes.trim().length < 3 || resolve.isPending} className="flex-1 rounded-lg bg-green-600 py-3 text-sm font-semibold text-white disabled:opacity-50">{resolve.isPending ? 'Saving…' : 'Save as fixed'}</button>
              </div>
            </form>
          )}

          {open && panel === 'escalate' && (
            <form className="space-y-3 rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-100" onSubmit={e => { e.preventDefault(); if (notes.trim().length >= 3 && !escalate.isPending) escalate.mutate(); }}>
              <h2 className="font-semibold text-slate-900">Why can't you finish it?</h2>
              <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={4} maxLength={2000} placeholder="Needs a part we do not have / needs a plumber…" className={field} />
              <p className="text-xs text-slate-400">Your manager is told and will decide what happens next.</p>
              <div className="flex gap-2">
                <button type="button" onClick={() => setPanel(null)} className="flex-1 rounded-lg border border-slate-200 py-3 text-sm font-medium text-slate-600">Back</button>
                <button type="submit" disabled={notes.trim().length < 3 || escalate.isPending} className="flex-1 rounded-lg bg-slate-800 py-3 text-sm font-semibold text-white disabled:opacity-50">{escalate.isPending ? 'Sending…' : 'Send to manager'}</button>
              </div>
            </form>
          )}

          {j.status === 'OPEN' && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">Waiting for your manager to assign this work order.</p>}

          {j.status === 'ESCALATED' && <p className="rounded-xl bg-purple-50 p-3 text-sm text-purple-800">You sent this back to your manager. It is no longer in your to-do list unless they assign it to you again.</p>}

          <section>
            <h2 className="mb-2 text-sm font-semibold text-slate-700">History</h2>
            <ul className="space-y-2 text-sm">
              {j.activity.map((a: any, i: number) => (
                <li key={i} className="rounded-lg bg-white p-3 ring-1 ring-slate-100">
                  <div className="flex justify-between text-xs text-slate-400"><span className="font-medium text-slate-600">{ACTION_TEXT[a.action] ?? label(a.action)}{a.by ? ` · ${a.by}` : ''}</span><span>{dateTimeOf(a.at)}</span></div>
                  {a.note && <p className="mt-1 text-slate-600">{a.note}</p>}
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
