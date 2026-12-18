'use client';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, CalendarOff, Check, CheckCircle2, ChevronDown, Clock, Plus, ShieldAlert, X } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { useAuthStore } from '@/store/auth';
import { cn } from '@/lib/utils';

const STATUS: Record<string, { text: string; chip: string }> = {
  PENDING: { text: 'Waiting', chip: 'bg-amber-100 text-amber-800' },
  APPROVED: { text: 'Approved', chip: 'bg-green-100 text-green-700' },
  DENIED: { text: 'Denied', chip: 'bg-red-100 text-red-700' },
  CANCELLED: { text: 'Cancelled', chip: 'bg-slate-100 text-slate-500' },
};
const input = 'w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500';
const fmtDay = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
const range = (r: any) => (r.startDate === r.endDate ? fmtDay(r.startDate) : `${fmtDay(r.startDate)} to ${fmtDay(r.endDate)}`);
const t12 = (hhmm: string) => new Date(`2000-01-01T${hhmm}:00`).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

export default function TimeOffPage() {
  const propertyId = useAuthStore(s => s.user?.propertyId);
  const qc = useQueryClient();
  const [tab, setTab] = useState<'waiting' | 'upcoming' | 'history'>('waiting');
  const [denying, setDenying] = useState<any | null>(null);
  const [revoking, setRevoking] = useState<any | null>(null);
  const [recording, setRecording] = useState(false);
  const today = localToday();

  const list = useQuery({
    queryKey: ['leave', propertyId],
    queryFn: () => api.get(`/properties/${propertyId}/leave`, { params: { status: 'ALL', from: daysAgo(90) } }).then(r => r.data),
    enabled: !!propertyId, refetchInterval: 60_000,
  });
  const refresh = () => { for (const k of ['leave', 'dashboard-summary', 'staffing-outlook', 'leave-impact', 'notifications', 'week-schedules', 'leave-between', 'tasks', 'employee-workload']) qc.invalidateQueries({ queryKey: [k] }); };
  const approve = useMutation({
    mutationFn: (id: string) => api.post(`/properties/${propertyId}/leave/${id}/decision`, { decision: 'APPROVED' }).then(r => r.data),
    onSuccess: (r: any) => {
      toast.success(`Approved${r.scheduleShiftsRemoved ? `. ${r.scheduleShiftsRemoved} shift${r.scheduleShiftsRemoved > 1 ? 's' : ''} taken off the schedule` : ''}${r.roomsFreed ? `, ${r.roomsFreed} room${r.roomsFreed > 1 ? 's' : ''} need a new housekeeper` : ''}`);
      refresh();
    },
    onError: e => toast.error(errorMessage(e, 'Could not approve.')),
  });

  const [confirmRisk, setConfirmRisk] = useState<{ req: any; summary: string } | null>(null);
  const tryApprove = async (r: any) => {
    try {
      const imp = await qc.fetchQuery({ queryKey: ['leave-impact', propertyId, r.id], queryFn: () => api.get(`/properties/${propertyId}/leave/${r.id}/impact`).then(x => x.data), staleTime: 0 });
      if (imp.verdict === 'risk') return setConfirmRisk({ req: r, summary: imp.summary });
    } catch { }
    approve.mutate(r.id);
  };

  const items: any[] = list.data?.items ?? [];
  const waiting = items.filter(i => i.status === 'PENDING').sort((a, b) => a.startDate.localeCompare(b.startDate));
  const upcoming = items.filter(i => i.status === 'APPROVED' && i.endDate >= today).sort((a, b) => a.startDate.localeCompare(b.startDate));
  const history = items.filter(i => !(i.status === 'PENDING' || (i.status === 'APPROVED' && i.endDate >= today))).sort((a, b) => b.startDate.localeCompare(a.startDate));
  const shown = tab === 'waiting' ? waiting : tab === 'upcoming' ? upcoming : history;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Time Off</h1>
          <p className="mt-0.5 text-sm text-slate-500">Requests from housekeepers and technicians. Approved days come off the schedule automatically.</p>
        </div>
        <button onClick={() => setRecording(true)} className="flex items-center gap-1.5 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"><Plus className="h-4 w-4" />Record time off</button>
      </div>

      <div className="inline-flex rounded-lg bg-slate-100 p-1" role="tablist">
        {([['waiting', 'Waiting', waiting.length], ['upcoming', 'Approved, upcoming', upcoming.length], ['history', 'History', history.length]] as const).map(([k, label, n]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={cn('flex items-center gap-2 rounded-md px-4 py-1.5 text-sm font-medium transition', tab === k ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700')}>
            {label}<span className={cn('rounded-full px-1.5 text-xs', k === 'waiting' && n > 0 ? 'bg-amber-500 text-white' : 'bg-slate-200 text-slate-600')}>{n}</span>
          </button>
        ))}
      </div>

      {list.isError && <div className="rounded-xl border border-red-100 bg-red-50 p-4 text-sm text-red-700">{errorMessage(list.error, 'Could not load requests.')} <button className="ml-2 font-medium underline" onClick={() => list.refetch()}>Try again</button></div>}
      {list.isLoading && <div className="space-y-3">{[0, 1].map(i => <div key={i} className="h-24 animate-pulse rounded-xl bg-slate-100" />)}</div>}
      {list.data && shown.length === 0 && (
        <div className="rounded-xl border border-dashed border-slate-200 bg-white py-14 text-center text-slate-400">
          <CalendarOff className="mx-auto mb-2 h-9 w-9 opacity-40" />
          <p className="text-sm">{tab === 'waiting' ? 'No requests are waiting for you.' : tab === 'upcoming' ? 'No approved time off coming up.' : 'Nothing in the last 90 days. Download older records from the Activity Log.'}</p>
        </div>
      )}

      <div className="space-y-3">
        {shown.map(r => {
          const st = STATUS[r.status];
          return (
            <div key={r.id} className="rounded-xl border border-slate-100 bg-white p-4 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-900">{r.employee.firstName} {r.employee.lastName}</span>
                    <span className="text-xs text-slate-400">{r.employee.jobRole}</span>
                    <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', st.chip)}>{st.text}</span>
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 text-sm text-slate-700"><Clock className="h-3.5 w-3.5 text-slate-400" />{range(r)}{r.allDay ? (r.days > 1 ? ` · ${r.days} days` : ' · whole day') : ` · ${t12(r.startTime)} to ${t12(r.endTime)}`}</div>
                  <p className="mt-1.5 text-sm text-slate-600">{r.reason}</p>
                  <p className="mt-1 text-xs text-slate-400">Asked {new Date(r.requestedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}{r.decidedBy ? ` · ${st.text.toLowerCase()} by ${r.decidedBy}` : ''}{r.decisionNote ? ` · “${r.decisionNote}”` : ''}</p>
                </div>
                <div className="flex flex-shrink-0 gap-2">
                  {r.status === 'PENDING' && (
                    <>
                      <button onClick={() => setDenying(r)} className="flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-50"><X className="h-3.5 w-3.5" />Deny</button>
                      <button disabled={approve.isPending} onClick={() => tryApprove(r)} className="flex items-center gap-1 rounded-lg bg-green-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-green-700 disabled:opacity-60"><Check className="h-3.5 w-3.5" />Approve</button>
                    </>
                  )}
                  {r.status === 'APPROVED' && r.endDate >= today && <button onClick={() => setRevoking(r)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-50">Cancel time off</button>}
                </div>
              </div>
              {r.status === 'PENDING' && propertyId && <ImpactPanel propertyId={propertyId} leaveId={r.id} />}
              {!!r.scheduleShiftsRemoved && <p className="mt-2 text-xs text-slate-400">{r.scheduleShiftsRemoved} shift{r.scheduleShiftsRemoved > 1 ? 's were' : ' was'} taken off the schedule.</p>}
            </div>
          );
        })}
      </div>

      {confirmRisk && (
        <Modal title="Approve anyway?" onClose={() => setConfirmRisk(null)}>
          <p className="flex items-start gap-2 text-sm text-red-800"><ShieldAlert className="mt-0.5 h-4 w-4 flex-shrink-0 text-red-600" />{confirmRisk.summary}</p>
          <p className="text-xs text-slate-500">You can still approve it, then add someone to those days from the Weekly Schedule.</p>
          <div className="flex gap-2">
            <button onClick={() => setConfirmRisk(null)} className="flex-1 rounded-lg border border-slate-200 py-2 text-sm text-slate-600">Back</button>
            <button onClick={() => { approve.mutate(confirmRisk.req.id); setConfirmRisk(null); }} className="flex-1 rounded-lg bg-red-600 py-2 text-sm font-medium text-white">Approve anyway</button>
          </div>
        </Modal>
      )}
      {denying && <DecisionModal title={`Deny ${denying.employee.firstName}'s request`} confirm="Deny request" required propertyId={propertyId!} url={`decision`} body={n => ({ decision: 'DENIED', note: n })} req={denying} onClose={() => setDenying(null)} onDone={() => { toast.success('Denied. They will see your reason.'); refresh(); }} />}
      {revoking && <DecisionModal title={`Cancel ${revoking.employee.firstName}'s approved time off`} confirm="Cancel time off" propertyId={propertyId!} url="revoke" body={n => ({ note: n })} req={revoking} onClose={() => setRevoking(null)} onDone={() => { toast.success('Time off cancelled. Their shifts are back on the schedule.'); refresh(); }} />}
      {recording && propertyId && <RecordModal propertyId={propertyId} onClose={() => setRecording(false)} onDone={refresh} />}
    </div>
  );
}

const VERDICT: Record<string, { box: string; icon: React.ReactNode; title: string }> = {
  safe: { box: 'border-green-200 bg-green-50 text-green-900', icon: <CheckCircle2 className="h-4 w-4 text-green-600" />, title: 'Safe to approve' },
  caution: { box: 'border-amber-200 bg-amber-50 text-amber-900', icon: <AlertTriangle className="h-4 w-4 text-amber-600" />, title: 'Probably fine, check the details' },
  risk: { box: 'border-red-200 bg-red-50 text-red-900', icon: <ShieldAlert className="h-4 w-4 text-red-600" />, title: 'Guests could be missed' },
  no_effect: { box: 'border-slate-200 bg-slate-50 text-slate-700', icon: <CheckCircle2 className="h-4 w-4 text-slate-400" />, title: 'No effect on coverage' },
};
const DAY_CHIP: Record<string, string> = { covered: 'bg-green-100 text-green-700', tight: 'bg-amber-100 text-amber-800', short: 'bg-red-100 text-red-700', unverified: 'bg-slate-100 text-slate-600', no_effect: 'bg-slate-100 text-slate-500' };
const DAY_TEXT: Record<string, string> = { covered: 'Covered', tight: 'Tight', short: 'Short', unverified: 'Cannot check', no_effect: 'Not working' };

// Checks the request against the guest list and past weeks, so the manager sees whether every guest still gets serviced.
function ImpactPanel({ propertyId, leaveId }: { propertyId: string; leaveId: string }) {
  const [open, setOpen] = useState(false);
  const q = useQuery({ queryKey: ['leave-impact', propertyId, leaveId], queryFn: () => api.get(`/properties/${propertyId}/leave/${leaveId}/impact`).then(r => r.data), staleTime: 30_000, refetchInterval: 120_000 });
  if (q.isLoading) return <div className="mt-3 h-12 animate-pulse rounded-lg bg-slate-100" />;
  if (q.isError) return <p className="mt-3 text-xs text-amber-700">Could not check staffing for this request. {errorMessage(q.error, '')} <button className="underline" onClick={() => q.refetch()}>Try again</button></p>;
  const d = q.data;
  const v = VERDICT[d.verdict] ?? VERDICT.caution;
  return (
    <div className={cn('mt-3 rounded-lg border p-3 text-sm', v.box)}>
      <div className="flex items-start gap-2">
        <span className="mt-0.5">{v.icon}</span>
        <div className="min-w-0 flex-1"><div className="font-medium">{v.title}</div><div className="text-[13px] opacity-90">{d.summary}</div></div>
        {d.days.length > 0 && <button onClick={() => setOpen(o => !o)} aria-expanded={open} className="flex flex-shrink-0 items-center gap-1 text-xs font-medium underline">{open ? 'Hide' : 'See each day'}<ChevronDown className={cn('h-3 w-3 transition', open && 'rotate-180')} /></button>}
      </div>
      {open && (
        <div className="mt-3 space-y-2">
          {d.days.map((x: any) => (
            <div key={x.date} className="rounded-md bg-white/70 p-2.5 text-slate-700">
              <div className="flex items-center gap-2">
                <span className="font-medium text-slate-900">{x.weekday.slice(0, 3)} {fmtDay(x.date).split(', ')[1]}</span>
                <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', DAY_CHIP[x.status])}>{DAY_TEXT[x.status]}</span>
                {x.status !== 'no_effect' && x.basis !== 'none' && <span className="ml-auto text-[11px] text-slate-400">checked against {x.basis}</span>}
              </div>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs">{x.notes.map((n: string, i: number) => <li key={i}>{n}</li>)}</ul>
            </div>
          ))}
          {d.truncated && <p className="text-xs opacity-80">Only the first 28 days of a longer request are checked.</p>}
        </div>
      )}
      {d.sources && <p className="mt-2 text-[11px] opacity-70">Guest list {d.sources.reservationsThrough ? `reaches ${fmtDay(d.sources.reservationsThrough)}` : 'not uploaded'}{d.sources.lastGuestListUpload ? `, uploaded ${new Date(d.sources.lastGuestListUpload).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : ''} · {d.sources.historyDays} days of past cleaning history.</p>}
    </div>
  );
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="w-full max-w-md space-y-4 rounded-xl bg-white p-5 shadow-xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between"><h2 className="font-semibold text-slate-900">{title}</h2><button onClick={onClose} aria-label="Close"><X className="h-4 w-4 text-slate-400" /></button></div>
        {children}
      </div>
    </div>
  );
}

function DecisionModal({ title, confirm, required, propertyId, url, body, req, onClose, onDone }: { title: string; confirm: string; required?: boolean; propertyId: string; url: string; body: (note: string) => object; req: any; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState('');
  const mut = useMutation({
    mutationFn: () => api.post(`/properties/${propertyId}/leave/${req.id}/${url}`, body(note.trim())).then(r => r.data),
    onSuccess: () => { onDone(); onClose(); },
    onError: e => toast.error(errorMessage(e)),
  });
  const ok = !required || note.trim().length >= 3;
  return (
    <Modal title={title} onClose={onClose}>
      <p className="text-sm text-slate-600">{range(req)}. {req.reason}</p>
      <div>
        <label className="mb-1 block text-xs font-medium text-slate-500">{required ? 'Reason (they will see this) *' : 'Note (optional)'}</label>
        <textarea value={note} onChange={e => setNote(e.target.value)} rows={3} maxLength={300} autoFocus className={input} placeholder={required ? 'We are fully booked that weekend…' : ''} />
      </div>
      <div className="flex gap-2">
        <button onClick={onClose} className="flex-1 rounded-lg border border-slate-200 py-2 text-sm text-slate-600">Back</button>
        <button disabled={!ok || mut.isPending} onClick={() => mut.mutate()} className="flex-1 rounded-lg bg-red-600 py-2 text-sm font-medium text-white disabled:opacity-50">{mut.isPending ? 'Saving…' : confirm}</button>
      </div>
    </Modal>
  );
}

function RecordModal({ propertyId, onClose, onDone }: { propertyId: string; onClose: () => void; onDone: () => void }) {
  const emps = useQuery({ queryKey: ['employees', propertyId, 'active'], queryFn: () => api.get(`/properties/${propertyId}/employees`, { params: { status: 'ACTIVE' } }).then(r => r.data) });
  const [employeeId, setEmployeeId] = useState('');
  const [part, setPart] = useState(false);
  const [start, setStart] = useState(localToday());
  const [end, setEnd] = useState('');
  const [from, setFrom] = useState('09:00');
  const [to, setTo] = useState('12:00');
  const [reason, setReason] = useState('');
  const staff = (emps.data ?? []).filter((e: any) => ['HOUSEKEEPING', 'MAINTENANCE'].includes(e.department));
  const valid = !!employeeId && !!start && reason.trim().length >= 3 && (!part || to > from) && (part || !end || end >= start);
  const mut = useMutation({
    mutationFn: () => api.post(`/properties/${propertyId}/leave`, { employeeId, startDate: start, endDate: part ? undefined : end || undefined, allDay: !part, startTime: part ? from : undefined, endTime: part ? to : undefined, reason: reason.trim() }).then(r => r.data),
    onSuccess: () => { toast.success('Recorded and approved'); onDone(); onClose(); },
    onError: e => toast.error(errorMessage(e)),
  });
  return (
    <Modal title="Record time off" onClose={onClose}>
      <p className="text-xs text-slate-500">For a sick call or something agreed in person. It is approved straight away and the shift comes off the schedule.</p>
      <div><label className="mb-1 block text-xs font-medium text-slate-500">Employee *</label>
        <select value={employeeId} onChange={e => setEmployeeId(e.target.value)} className={input}><option value="">Choose…</option>{staff.map((e: any) => <option key={e.id} value={e.id}>{e.firstName} {e.lastName} ({e.jobRole})</option>)}</select></div>
      <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={part} onChange={e => setPart(e.target.checked)} /> Only part of one day</label>
      <div className="grid grid-cols-2 gap-3">
        <div><label className="mb-1 block text-xs font-medium text-slate-500">{part ? 'Day' : 'First day'}</label><input type="date" value={start} onChange={e => setStart(e.target.value)} className={input} /></div>
        {!part ? <div><label className="mb-1 block text-xs font-medium text-slate-500">Last day</label><input type="date" min={start} value={end} onChange={e => setEnd(e.target.value)} className={input} /></div>
          : <div className="grid grid-cols-2 gap-2"><div><label className="mb-1 block text-xs font-medium text-slate-500">From</label><input type="time" value={from} onChange={e => setFrom(e.target.value)} className={input} /></div><div><label className="mb-1 block text-xs font-medium text-slate-500">Until</label><input type="time" value={to} onChange={e => setTo(e.target.value)} className={input} /></div></div>}
      </div>
      <div><label className="mb-1 block text-xs font-medium text-slate-500">Reason *</label><input value={reason} onChange={e => setReason(e.target.value)} maxLength={300} placeholder="Called in sick" className={input} /></div>
      <div className="flex gap-2">
        <button onClick={onClose} className="flex-1 rounded-lg border border-slate-200 py-2 text-sm text-slate-600">Cancel</button>
        <button disabled={!valid || mut.isPending} onClick={() => mut.mutate()} className="flex-1 rounded-lg bg-brand-600 py-2 text-sm font-medium text-white disabled:opacity-50">{mut.isPending ? 'Saving…' : 'Record'}</button>
      </div>
    </Modal>
  );
}
