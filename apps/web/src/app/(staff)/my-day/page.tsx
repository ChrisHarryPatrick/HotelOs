'use client';
import { Suspense, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { BedDouble, CheckCircle2, ChevronLeft, ChevronRight, Clock, NotebookPen, Play, Shirt, Square, Wrench } from 'lucide-react';
import { ProblemForm } from '@/components/staff/ProblemForm';
import { submit, useOutbox } from '@/lib/outbox';
import { applyToDay } from '@/lib/pending';
import { LIVE_QUERY } from '@/lib/live';
import { api, errorMessage } from '@/lib/api';
import { useAuthStore } from '@/store/auth';
import { TASK_TYPE_LABELS, cn } from '@/lib/utils';
import { ServicePicker, serviceLabel, serviceReady } from '@/components/staff/ServicePicker';
import { ErrorBox, Empty, Loading, Pill, DEFAULT_TYPE_STYLE, TASK_PRIORITY_STYLE, TASK_TYPE_STYLE, dayLabel, label, timeOf } from '@/components/staff/ui';

const STOP_REASONS = [
  ['GUEST_IN_ROOM', 'Guest is in the room'],
  ['NEED_SUPPLIES', 'Waiting for supplies or linen'],
  ['NEEDS_REPAIR', 'Something needs fixing first'],
  ['URGENT_ELSEWHERE', 'Asked to do something more urgent'],
  ['STARTED_BY_MISTAKE', 'Started by mistake'],
  ['OTHER', 'Other reason'],
] as const;

const SKIP_REASONS = [
  ['DO_NOT_DISTURB', 'Do not disturb'],
  ['GUEST_DECLINED', 'Guest declined service'],
  ['NO_ACCESS', 'Could not get into the room'],
  ['OTHER', 'Other reason'],
] as const;

const jobName = (t: any) => (t.room ? `room ${t.room.number}` : t.area?.name ?? t.title);

function addDay(day: string, n: number) {
  return new Date(Date.parse(day + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);
}

export default function MyDayPage() {
  const propertyId = useAuthStore(s => s.user?.propertyId);
  const qc = useQueryClient();
  const [date, setDate] = useState<string | undefined>(() => {
    const d = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('d');
    return d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : undefined;
  });
  const [finishing, setFinishing] = useState<any | null>(null);
  const [skipping, setSkipping] = useState<any | null>(null);
  const [stopping, setStopping] = useState<any | null>(null);
  const [reporting, setReporting] = useState<{ id: string; number: string } | null>(null);
  const unsent = useOutbox();
  const base = `/properties/${propertyId}/my/housekeeping`;

  const day = useQuery({
    queryKey: ['hk-day', propertyId, date],
    queryFn: () => api.get(`${base}/day`, { params: { date } }).then(r => r.data),
    enabled: !!propertyId,
    ...LIVE_QUERY,
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['hk-day'] });

  const start = useMutation({
    mutationFn: (t: any) => submit({ label: `Start ${jobName(t)}`, method: 'patch', url: `${base}/tasks/${t.id}/start`, effect: { target: 'task', id: t.id, kind: 'start' } }),
    onSuccess: ({ sent }) => { if (sent) toast.success('Started'); refresh(); },
    onError: e => toast.error(errorMessage(e)),
  });

  const d = applyToDay(day.data, unsent); // includes what is still waiting to be sent
  const shownDate: string | undefined = d?.date;
  const isToday = !!d && d.date === d.today;
  const cardProps = (t: any) => ({ busy: start.isPending && start.variables?.id === t.id, onStart: () => start.mutate(t), onFinish: () => setFinishing(t), onStop: () => setStopping(t), onSkip: () => setSkipping(t), onReport: () => setReporting(t.room), canAct: isToday, checkoutFrom: d?.beforeCheckout && t.type === 'CLEANING_CHECKOUT' ? d.checkoutTime : null });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <button onClick={() => shownDate && setDate(addDay(shownDate, -1))} disabled={!shownDate} className="rounded-lg p-2 text-slate-500 active:bg-slate-100 disabled:opacity-30" aria-label="Previous day"><ChevronLeft className="h-5 w-5" /></button>
        <div className="text-center">
          <div className="text-base font-semibold text-slate-900">{shownDate ? dayLabel(shownDate) : '…'}</div>
          {d && !isToday && <button onClick={() => setDate(undefined)} className="text-xs font-medium text-brand-600 underline">Back to today</button>}
          {isToday && <div className="text-xs text-slate-400">Today</div>}
        </div>
        <button onClick={() => shownDate && setDate(addDay(shownDate, 1))} disabled={!shownDate} className="rounded-lg p-2 text-slate-500 active:bg-slate-100 disabled:opacity-30" aria-label="Next day"><ChevronRight className="h-5 w-5" /></button>
      </div>

      {day.isLoading && <Loading />}
      {day.isError && !d && <ErrorBox message={errorMessage(day.error, 'Could not load your rooms.')} onRetry={() => day.refetch()} />}

      {d && (
        <>
          <section className="rounded-xl bg-slate-900 p-4 text-white">
            <div className="flex items-end justify-between gap-3">
              <div>
                <div className="num text-4xl font-semibold leading-none">{Math.max(0, d.summary.total - d.summary.done)}</div>
                <div className="mt-1 text-xs font-medium text-white/60">{d.summary.total - d.summary.done === 1 ? 'job left' : 'jobs left'} of {d.summary.total}</div>
              </div>
              <div className="text-right">
                <div className="num text-2xl font-semibold leading-none">{d.summary.remainingMinutes ? `${Math.floor(d.summary.remainingMinutes / 60)}h ${d.summary.remainingMinutes % 60}m` : '0m'}</div>
                <div className="mt-1 text-xs font-medium text-white/60">of cleaning</div>
              </div>
            </div>
            <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-white/15" role="progressbar" aria-label="Jobs done" aria-valuemin={0} aria-valuemax={d.summary.total} aria-valuenow={d.summary.done}>
              <div className="h-full bg-brand-300 transition-all" style={{ width: `${d.summary.total ? Math.round((d.summary.done / d.summary.total) * 100) : 0}%` }} />
            </div>
            <div className="mt-3 flex items-center gap-2 text-xs text-white/70">
              {d.shift ? (
                <>
                  {d.shift.isLaundry ? <Shirt className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
                  <span>{d.shift.isLaundry ? 'Laundry shift' : 'Shift'} <span className="num">{timeOf(d.shift.shiftStart)} – {timeOf(d.shift.shiftEnd)}</span></span>
                </>
              ) : <span>No shift scheduled this day.</span>}
            </div>
          </section>

          {d.carriedOver.length > 0 && isToday && (
            <section>
              <h2 className="mb-2 text-sm font-semibold text-amber-700">Not finished from earlier days</h2>
              <div className="space-y-2">{byUrgency(d.carriedOver).map((t: any) => <TaskCard key={t.id} t={t} {...cardProps(t)} />)}</div>
            </section>
          )}

          {d.tasks.length === 0 ? (
            <Empty icon={<BedDouble className="h-10 w-10" />} title="Nothing assigned" hint={isToday ? 'Your manager has not assigned any work for today yet.' : 'Nothing was assigned this day.'} />
          ) : (
            <TaskGroups tasks={d.tasks} cardProps={cardProps} beforeCheckout={!!d.beforeCheckout} />
          )}
        </>
      )}

      {reporting && (
        <Sheet title="" onClose={() => {}}>
          <Suspense fallback={null}>
            <ProblemForm base={`/properties/${propertyId}/my/housekeeping`} postPath="/issues" backHref="/my-day" heading="Report a problem"
              submitText="Send to maintenance" successText="Sent to maintenance" invalidate={['hk-issues']} room={reporting} onClose={() => setReporting(null)} />
          </Suspense>
        </Sheet>
      )}
      {finishing && <FinishSheet task={finishing} base={base} onClose={() => setFinishing(null)} onDone={() => { setFinishing(null); refresh(); qc.invalidateQueries({ queryKey: ['hk-history'] }); }} />}
      {stopping && <StopSheet task={stopping} base={base} onClose={() => setStopping(null)} onDone={() => { setStopping(null); refresh(); }} />}
      {skipping && <SkipSheet task={skipping} base={base} onClose={() => setSkipping(null)} onDone={() => { setSkipping(null); refresh(); }} />}
    </div>
  );
}

const PRIORITY_RANK: Record<string, number> = { URGENT: 0, HIGH: 1, NORMAL: 2, LOW: 3 };
const TYPE_RANK: Record<string, number> = { CLEANING_CHECKOUT: 0, CLEANING_STAYOVER: 1, CLEANING_PUBLIC_AREA: 2 };
const roomKey = (t: any) => (t.room ? t.room.number : t.area?.name ?? t.title ?? '');
const byRoom = (a: any, b: any) => (a.room && !b.room ? -1 : !a.room && b.room ? 1 : roomKey(a).localeCompare(roomKey(b), undefined, { numeric: true }));
const byPriority = (a: any, b: any) => (PRIORITY_RANK[a.priority] ?? 2) - (PRIORITY_RANK[b.priority] ?? 2);

const SORTS = {
  smart: { label: 'Suggested order', fn: (a: any, b: any) => byPriority(a, b) || byRoom(a, b) },
  room: { label: 'Room number', fn: byRoom },
  priority: { label: 'Priority', fn: byPriority },
  type: { label: 'Job type', fn: (a: any, b: any) => (TYPE_RANK[a.type] ?? 9) - (TYPE_RANK[b.type] ?? 9) || byRoom(a, b) },
  short: { label: 'Shortest first', fn: (a: any, b: any) => (a.estimatedMinutes ?? 999) - (b.estimatedMinutes ?? 999) || byRoom(a, b) },
  long: { label: 'Longest first', fn: (a: any, b: any) => (b.estimatedMinutes ?? 0) - (a.estimatedMinutes ?? 0) || byRoom(a, b) },
  recent: { label: 'Finished most recently', fn: (a: any, b: any) => new Date(b.completedAt ?? 0).getTime() - new Date(a.completedAt ?? 0).getTime() },
} as const;
type SortKey = keyof typeof SORTS;
const byUrgency = (list: any[]) => [...list].sort(SORTS.smart.fn);
const clockLabel = (hhmm: string) => new Date(`2000-01-01T${hhmm}:00`).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const isCheckout = (t: any) => (t.type === 'CLEANING_CHECKOUT' ? 1 : 0);
// Until check-out time the guests are still in those rooms, so everything else comes first; after it, check-outs lead.
const suggested = (beforeCheckout: boolean) => (a: any, b: any) =>
  beforeCheckout ? isCheckout(a) - isCheckout(b) || byPriority(a, b) || byRoom(a, b) : byPriority(a, b) || isCheckout(b) - isCheckout(a) || byRoom(a, b);

// The day split the way a housekeeper thinks about it: still to do, being worked on, and done.
function TaskGroups({ tasks, cardProps: baseProps, beforeCheckout }: { tasks: any[]; cardProps: (t: any) => any; beforeCheckout: boolean }) {
  const ongoing = tasks.filter(t => t.status === 'IN_PROGRESS' || t.status === 'PAUSED');
  const done = tasks.filter(t => t.status === 'COMPLETED');
  const pending = tasks.filter(t => !['IN_PROGRESS', 'PAUSED', 'COMPLETED'].includes(t.status));

  const [picked, setPicked] = useState<'pending' | 'ongoing' | 'completed' | null>(null);
  const [sort, setSort] = useState<SortKey>(() => {
    const saved = typeof window === 'undefined' ? null : window.localStorage.getItem('hk-sort');
    return saved && saved in SORTS ? (saved as SortKey) : 'smart';
  });
  const tab = picked ?? (ongoing.length ? 'ongoing' : pending.length ? 'pending' : done.length ? 'completed' : 'pending');
  // Starting a room keeps you on the list you are on, so the next one is right there
  const cardProps = (t: any) => { const props = baseProps(t); return { ...props, onStart: () => { setPicked(tab); props.onStart(); } }; };
  const chooseSort = (k: SortKey) => { setSort(k); try { window.localStorage.setItem('hk-sort', k); } catch { } };

  const lists = { pending, ongoing, completed: done };
  const tabs = [
    { key: 'pending', label: 'To do', n: pending.length },
    { key: 'ongoing', label: 'In progress', n: ongoing.length },
    { key: 'completed', label: 'Done', n: done.length },
  ] as const;
  const empty = {
    pending: 'Nothing left to start. Nice work.',
    ongoing: 'Nothing started yet. Open To do and tap Start.',
    completed: 'Finished rooms will show up here.',
  };
  const fn = sort !== 'smart' ? SORTS[sort].fn : tab === 'completed' ? SORTS.recent.fn : suggested(beforeCheckout);
  const shown = [...lists[tab]].sort(fn);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-200/70 p-1" role="tablist">
        {tabs.map(t => (
          <button key={t.key} role="tab" aria-selected={tab === t.key} onClick={() => setPicked(t.key)}
            className={cn('flex min-h-[2.75rem] items-center justify-center gap-1.5 rounded-lg text-sm font-semibold', tab === t.key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600')}>
            {t.label}
            <span className={cn('num min-w-[1.25rem] rounded-md px-1.5 text-xs leading-5', tab === t.key ? 'bg-slate-900 text-white' : 'bg-white text-slate-600')}>{t.n}</span>
          </button>
        ))}
      </div>

      <div className="flex items-center justify-between gap-2 text-sm">
        <label htmlFor="hk-sort" className="text-xs font-medium text-slate-500">Sort by</label>
        <select id="hk-sort" value={sort} onChange={e => chooseSort(e.target.value as SortKey)}
          className="flex-1 max-w-[14rem] rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-500">
          {(Object.keys(SORTS) as SortKey[]).map(k => <option key={k} value={k}>{SORTS[k].label}</option>)}
        </select>
      </div>

      {shown.length === 0
        ? <p className="rounded-xl border border-dashed border-slate-200 bg-white px-4 py-6 text-center text-sm text-slate-400">{empty[tab]}</p>
        : <div className="space-y-2">{shown.map(t => <TaskCard key={t.id} t={t} {...cardProps(t)} />)}</div>}
    </div>
  );
}

function TaskCard({ t, onStart, onFinish, onStop, onSkip, onReport, busy, canAct, checkoutFrom }: { checkoutFrom?: string | null; t: any; onStart: () => void; onFinish: () => void; onStop: () => void; onSkip: () => void; onReport: () => void; busy: boolean; canAct: boolean }) {
  const done = t.status === 'COMPLETED';
  const style = TASK_TYPE_STYLE[t.type] ?? DEFAULT_TYPE_STYLE;
  const running = t.status === 'IN_PROGRESS';
  const hot = !done && ['URGENT', 'HIGH'].includes(t.priority);
  return (
    <div className={cn('rounded-xl border border-l-4 bg-white p-4', style.stripe, running ? 'border-amber-400 ring-2 ring-amber-300' : 'border-line', done && 'opacity-75')}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <span className={cn('font-semibold leading-none', t.room ? 'num text-4xl' : 'font-display text-2xl')}>{t.room ? t.room.number : t.area?.name ?? t.title}</span>
            {t.room?.floor && <span className="text-xs text-slate-400">{t.room.floor.name}</span>}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <Pill className={style.chip}>{TASK_TYPE_LABELS[t.type] ?? label(t.type)}</Pill>
            {t.estimatedMinutes && t.type !== 'CLEANING_PUBLIC_AREA' && !done ? <span className="num text-xs text-slate-500">about {t.estimatedMinutes} min</span> : null}
          </div>
        </div>
        <div className="flex flex-col items-end gap-1">
          {done && <Pill className="bg-green-100 text-green-800">Done</Pill>}
          {running && <Pill className="bg-amber-200 text-amber-900">In progress</Pill>}
          {hot && <Pill className={TASK_PRIORITY_STYLE[t.priority]}>{t.priority === 'URGENT' ? 'Do first' : 'High priority'}</Pill>}
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 empty:hidden">
        {t.room?.doNotDisturb && <span className="font-semibold text-red-700">Do not disturb</span>}
        {done && t.actualMinutes ? <span className="num">took {t.actualMinutes} min</span> : null}
        {done && t.completedAt ? <span className="num">finished {timeOf(t.completedAt)}</span> : null}
        {done && serviceLabel(t.serviceProvided) ? <span className="font-medium text-slate-700">{serviceLabel(t.serviceProvided)}</span> : null}
      </div>
      {!done && (t.priorityReason || checkoutFrom) && (
        <p className="mt-2 text-xs font-medium text-slate-600">
          {[t.priorityReason, checkoutFrom && !running ? `Checkout is ${clockLabel(checkoutFrom)}, do stayovers first` : null].filter(Boolean).join(' · ')}
        </p>
      )}
      {t.description?.trim() && (
        <div className="mt-3 flex gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <NotebookPen className="mt-0.5 h-4 w-4 flex-shrink-0 text-amber-600" />
          <div className="min-w-0"><div className="text-xs font-semibold uppercase tracking-wide text-amber-700">Note from your manager</div><p className="mt-0.5 whitespace-pre-wrap break-words">{t.description}</p></div>
        </div>
      )}
      {t.status === 'ASSIGNED' && t.history?.[0]?.notes && (
        <p className="mt-2 rounded-lg bg-rose-50 p-2 text-xs text-rose-800">{t.history[0].notes} <span className="text-rose-400">· {timeOf(t.history[0].createdAt)}</span></p>
      )}
      {t.waiting && <p className="mt-2 text-xs font-medium text-amber-700">Saved on this phone, waiting to send</p>}
      {t.notes?.trim() && <p className="mt-2 rounded-lg bg-slate-50 p-2 text-xs text-slate-600"><span className="font-medium">Your note:</span> {t.notes}</p>}
      {canAct && !done && (
        <div className="mt-3 flex gap-2">
          {t.status === 'ASSIGNED' && (
            <>
              <button disabled={busy} onClick={onStart} className="flex min-h-[3rem] flex-1 items-center justify-center gap-2 rounded-lg bg-brand-600 text-base font-semibold text-white active:bg-brand-700 disabled:opacity-60"><Play className="h-4 w-4" />Start</button>
              <button onClick={onSkip} className="rounded-lg border border-slate-200 px-4 py-3 text-sm font-medium text-slate-600 active:bg-slate-50">Can't do</button>
            </>
          )}
          {t.status === 'IN_PROGRESS' && (
            <>
              <button onClick={onFinish} className="flex min-h-[3rem] flex-1 items-center justify-center gap-2 rounded-lg bg-green-600 text-base font-semibold text-white active:bg-green-700"><CheckCircle2 className="h-4 w-4" />{t.room ? 'Finish room' : 'Finish'}</button>
              <button onClick={onStop} className="flex items-center gap-1.5 rounded-lg border border-rose-200 px-4 py-3 text-sm font-medium text-rose-700 active:bg-rose-50"><Square className="h-4 w-4" />Stop</button>
            </>
          )}
        </div>
      )}
      {t.room && !done && (
        <button onClick={onReport} className="mt-3 flex items-center gap-1.5 text-xs font-medium text-slate-500 underline-offset-2 hover:underline"><Wrench className="h-3.5 w-3.5" />Report a problem or guest damage</button>
      )}
    </div>
  );
}

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40" onClick={onClose}>
      <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-t-2xl bg-white p-5 pb-8 shadow-2xl" onClick={e => e.stopPropagation()}>
        {title && <h2 className="mb-3 text-lg font-semibold text-slate-900">{title}</h2>}
        {children}
      </div>
    </div>
  );
}

function FinishSheet({ task, base, onClose, onDone }: { task: any; base: string; onClose: () => void; onDone: () => void }) {
  const stayover = task.type === 'CLEANING_STAYOVER';
  const [notes, setNotes] = useState('');
  const [service, setService] = useState('');
  const mut = useMutation({
    mutationFn: () => submit({ label: `Finish ${jobName(task)}`, method: 'patch', url: `${base}/tasks/${task.id}/complete`, json: { notes: notes.trim() || undefined, serviceProvided: stayover ? service : undefined }, effect: { target: 'task', id: task.id, kind: 'complete' } }),
    onSuccess: ({ sent }) => { toast.success(sent ? `Room ${task.room?.number ?? ''} finished` : 'Saved. It will be sent when you are back on the wifi.'); onDone(); },
    onError: e => toast.error(errorMessage(e)),
  });
  return (
    <Sheet title={`Finish ${task.room ? 'room ' + task.room.number : task.title}?`} onClose={onClose}>
      {task.description?.trim() && <p className="mb-3 rounded-lg bg-amber-50 p-2 text-xs text-amber-900"><span className="font-semibold">Manager's note:</span> {task.description}</p>}
      {stayover ? (
        <ServicePicker value={service} onChange={setService} notes={notes} onNotes={setNotes} />
      ) : (
        <>
          <label className="mb-1 block text-sm text-slate-600">Anything the manager should know? (optional)</label>
          <textarea value={notes} onChange={e => setNotes(e.target.value)} maxLength={1000} rows={3} className="w-full rounded-lg border border-slate-200 p-3 text-base focus:outline-none focus:ring-2 focus:ring-brand-500" placeholder="Low on towels, stain on carpet…" />
        </>
      )}
      <div className="mt-4 flex gap-2">
        <button onClick={onClose} className="flex-1 rounded-lg border border-slate-200 py-3 text-sm font-medium text-slate-600">Back</button>
        <button disabled={mut.isPending || !serviceReady(stayover, service, notes)} onClick={() => mut.mutate()} className="flex-1 rounded-lg bg-green-600 py-3 text-sm font-semibold text-white disabled:opacity-50">{mut.isPending ? 'Saving…' : 'Mark finished'}</button>
      </div>
    </Sheet>
  );
}

function StopSheet({ task, base, onClose, onDone }: { task: any; base: string; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState<string>('');
  const [note, setNote] = useState('');
  const needsNote = reason === 'OTHER' && note.trim().length < 3;
  const mut = useMutation({
    mutationFn: () => submit({ label: `Stop ${jobName(task)}`, method: 'patch', url: `${base}/tasks/${task.id}/stop`, json: { reason, note: note.trim() || undefined }, effect: { target: 'task', id: task.id, kind: 'stop' } }),
    onSuccess: ({ sent }) => { toast.success(sent ? 'Stopped. It is back in your To do list.' : 'Saved. It will be sent when you are back on the wifi.'); onDone(); },
    onError: e => toast.error(errorMessage(e)),
  });
  return (
    <Sheet title={`Why are you stopping ${task.room ? 'room ' + task.room.number : 'this job'}?`} onClose={onClose}>
      <div className="space-y-2">
        {STOP_REASONS.map(([v, text]) => (
          <button key={v} onClick={() => setReason(v)} aria-pressed={reason === v} className={cn('w-full rounded-lg border px-4 py-2.5 text-left text-sm', reason === v ? 'border-brand-500 bg-brand-50 font-medium text-brand-800' : 'border-slate-200 text-slate-700')}>{text}</button>
        ))}
      </div>
      <input value={note} onChange={e => setNote(e.target.value)} maxLength={500} placeholder={reason === 'OTHER' ? 'What happened? (required)' : 'Add a note (optional)'} className="mt-3 w-full rounded-lg border border-slate-200 p-3 text-base focus:outline-none focus:ring-2 focus:ring-brand-500" />
      <div className="mt-4 flex gap-2">
        <button onClick={onClose} className="flex-1 rounded-lg border border-slate-200 py-3 text-sm font-medium text-slate-600">Keep cleaning</button>
        <button disabled={!reason || needsNote || mut.isPending} onClick={() => mut.mutate()} className="flex-1 rounded-lg bg-rose-600 py-3 text-sm font-semibold text-white disabled:opacity-50">{mut.isPending ? 'Saving…' : 'Stop'}</button>
      </div>
    </Sheet>
  );
}

function SkipSheet({ task, base, onClose, onDone }: { task: any; base: string; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState<string>('');
  const [note, setNote] = useState('');
  const mut = useMutation({
    mutationFn: () => submit({ label: `Can't do ${jobName(task)}`, method: 'patch', url: `${base}/tasks/${task.id}/skip`, json: { reason, note: note.trim() || undefined }, effect: { target: 'task', id: task.id, kind: 'skip' } }),
    onSuccess: ({ sent }) => { toast.success(sent ? 'Your manager will see why' : 'Saved. Your manager sees why once you are back on the wifi.'); onDone(); },
    onError: e => toast.error(errorMessage(e)),
  });
  return (
    <Sheet title={`Why can't you do ${task.room ? 'room ' + task.room.number : 'this'}?`} onClose={onClose}>
      <div className="space-y-2">
        {SKIP_REASONS.map(([v, text]) => (
          <button key={v} onClick={() => setReason(v)} className={cn('w-full rounded-lg border px-4 py-3 text-left text-sm', reason === v ? 'border-brand-500 bg-brand-50 font-medium text-brand-800' : 'border-slate-200 text-slate-700')}>{text}</button>
        ))}
      </div>
      <input value={note} onChange={e => setNote(e.target.value)} maxLength={500} placeholder="Add a note (optional)" className="mt-3 w-full rounded-lg border border-slate-200 p-3 text-base focus:outline-none focus:ring-2 focus:ring-brand-500" />
      <div className="mt-4 flex gap-2">
        <button onClick={onClose} className="flex-1 rounded-lg border border-slate-200 py-3 text-sm font-medium text-slate-600">Back</button>
        <button disabled={!reason || mut.isPending} onClick={() => mut.mutate()} className="flex-1 rounded-lg bg-slate-800 py-3 text-sm font-semibold text-white disabled:opacity-50">{mut.isPending ? 'Saving…' : 'Send to manager'}</button>
      </div>
    </Sheet>
  );
}
