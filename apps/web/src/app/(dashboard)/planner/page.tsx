'use client';
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, CheckCircle2, CalendarRange, RefreshCw, Save, Users } from 'lucide-react';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/store/auth';
import { RoomTimes } from '@/components/tasks/RoomTimes';

type Draft = {
  start: string;
  checkoutMinutes: string;
  stayoverMinutes: string;
  shiftMinutes: string;
  allowanceMinutes: string;
  stayoversTotal: string;
  checkouts: Record<string, string>;
  housekeepers: Record<string, string>;
};

const STATUS_STYLE: Record<string, string> = {
  OK: 'bg-green-50 text-green-700 border-green-200',
  TIGHT: 'bg-amber-50 text-amber-700 border-amber-200',
  OVERTIME: 'bg-red-50 text-red-700 border-red-200',
  NO_STAFF: 'bg-red-50 text-red-700 border-red-200',
};
const STATUS_LABEL: Record<string, string> = { OK: 'OK', TIGHT: 'Tight', OVERTIME: 'Overtime', NO_STAFF: 'No staff' };

function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function dayLabel(date: string) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

function buildQuery(draft: Draft) {
  const params = new URLSearchParams({ start: draft.start });
  (['checkoutMinutes', 'stayoverMinutes', 'shiftMinutes', 'allowanceMinutes'] as const).forEach(k => {
    if (draft[k].trim() !== '') params.set(k, draft[k].trim());
  });
  const overrides: any = {};
  if (draft.stayoversTotal.trim() !== '') overrides.stayoversTotal = draft.stayoversTotal.trim();
  const pick = (m: Record<string, string>) =>
    Object.fromEntries(Object.entries(m).filter(([, v]) => v.trim() !== ''));
  const co = pick(draft.checkouts);
  const hk = pick(draft.housekeepers);
  if (Object.keys(co).length) overrides.checkouts = co;
  if (Object.keys(hk).length) overrides.housekeepers = hk;
  if (Object.keys(overrides).length) params.set('overrides', JSON.stringify(overrides));
  return params.toString();
}

const numField =
  'w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-800 focus:border-brand-400 focus:outline-none focus:ring-1 focus:ring-brand-300';

export default function PlannerPage() {
  const user = useAuthStore(s => s.user);
  const propertyId = user?.propertyId;
  const qc = useQueryClient();

  const emptyDraft = (): Draft => ({
    start: localToday(),
    checkoutMinutes: '',
    stayoverMinutes: '',
    shiftMinutes: '',
    allowanceMinutes: '',
    stayoversTotal: '',
    checkouts: {},
    housekeepers: {},
  });
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [applied, setApplied] = useState<Draft>(draft);
  const [selectedDay, setSelectedDay] = useState(0);
  const [onlyServiced, setOnlyServiced] = useState(true);

  const query = useQuery({
    queryKey: ['weekly-plan', propertyId, buildQuery(applied)],
    queryFn: () => api.get(`/properties/${propertyId}/tasks/weekly-plan?${buildQuery(applied)}`).then(r => r.data),
    enabled: !!propertyId,
    placeholderData: prev => prev,
  });
  const plan = query.data;

  useEffect(() => {
    if (!plan) return;
    setDraft(d => (d.checkoutMinutes === '' ? {
      ...d,
      checkoutMinutes: String(plan.settings.checkoutMinutes),
      stayoverMinutes: String(plan.settings.stayoverMinutes),
      shiftMinutes: String(plan.settings.shiftMinutes),
      allowanceMinutes: String(plan.settings.allowanceMinutes),
    } : d));
  }, [plan]);

  const saveMut = useMutation({
    mutationFn: () => api.put(`/properties/${propertyId}/tasks/planner-settings`, {
      checkoutMinutes: Number(draft.checkoutMinutes),
      stayoverMinutes: Number(draft.stayoverMinutes),
      shiftMinutes: Number(draft.shiftMinutes),
      allowanceMinutes: Number(draft.allowanceMinutes),
    }).then(r => r.data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['weekly-plan'] });
      toast.success('Saved. “Create today’s jobs” will use these cleaning times and shift length.');
    },
    onError: (err: any) => toast.error(err?.response?.data?.message ?? 'Could not save settings'),
  });

  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(applied), [draft, applied]);
  const days: any[] = plan?.days ?? [];
  const day = days[Math.min(selectedDay, Math.max(days.length - 1, 0))];

  const setOverride = (kind: 'checkouts' | 'housekeepers', date: string, value: string) =>
    setDraft(d => ({ ...d, [kind]: { ...d[kind], [date]: value.replace(/\D/g, '') } }));

  const rotationRows: any[] = (plan?.rotation ?? []).filter((r: any) => !onlyServiced || r.marks.some((m: string) => m === 'SO' || m === 'CO' || m === 'REQ'));
  const errorMessage = (query.error as any)?.response?.data?.message;

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <CalendarRange className="w-6 h-6 text-brand-600" /> Weekly Housekeeping Plan
          </h1>
          <p className="text-slate-500 text-sm mt-0.5">
            Built from live reservations and the staff schedule. Stayover service follows length of stay; check-outs are always cleaned.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => { const fresh = { ...emptyDraft(), start: draft.start, checkoutMinutes: draft.checkoutMinutes, stayoverMinutes: draft.stayoverMinutes, shiftMinutes: draft.shiftMinutes, allowanceMinutes: draft.allowanceMinutes }; setDraft(fresh); setApplied(fresh); }}
            className="px-3 py-2 text-sm font-medium text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
          >
            Reset to live data
          </button>
          <button
            onClick={() => { setApplied(draft); setSelectedDay(0); }}
            disabled={!dirty && !query.isError}
            className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-brand-600 hover:bg-brand-700 rounded-lg shadow-sm disabled:opacity-50"
          >
            <RefreshCw className={cn('w-4 h-4', query.isFetching && 'animate-spin')} /> Recalculate
          </button>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-100 shadow-sm p-4">
        <h2 className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-3">Inputs</h2>
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
          <label className="text-xs text-slate-500">Week starts
            <input type="date" className={numField} value={draft.start} onChange={e => setDraft(d => ({ ...d, start: e.target.value }))} />
          </label>
          <label className="text-xs text-slate-500">Full check-out clean (min)
            <input inputMode="numeric" className={numField} value={draft.checkoutMinutes} onChange={e => setDraft(d => ({ ...d, checkoutMinutes: e.target.value.replace(/\D/g, '') }))} />
          </label>
          <label className="text-xs text-slate-500">Stayover service (min)
            <input inputMode="numeric" className={numField} value={draft.stayoverMinutes} onChange={e => setDraft(d => ({ ...d, stayoverMinutes: e.target.value.replace(/\D/g, '') }))} />
          </label>
          <label className="text-xs text-slate-500">Shift length (min)
            <input inputMode="numeric" className={numField} value={draft.shiftMinutes} onChange={e => setDraft(d => ({ ...d, shiftMinutes: e.target.value.replace(/\D/g, '') }))} />
          </label>
          <label className="text-xs text-slate-500">Break / travel allowance (min)
            <input inputMode="numeric" className={numField} value={draft.allowanceMinutes} onChange={e => setDraft(d => ({ ...d, allowanceMinutes: e.target.value.replace(/\D/g, '') }))} />
          </label>
          <label className="text-xs text-slate-500">Total occupied stayover rooms
            <input
              inputMode="numeric"
              className={numField}
              placeholder={days[0] ? `Live: ${days[0].liveStayoverOccupied}` : 'Live count'}
              value={draft.stayoversTotal}
              onChange={e => setDraft(d => ({ ...d, stayoversTotal: e.target.value.replace(/\D/g, '') }))}
            />
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-3 mt-3 text-xs text-slate-500">
          <span>Leave a field blank to use live data. Check-outs and housekeepers per day can be changed in the table below.</span>
          <button
            onClick={() => saveMut.mutate()}
            disabled={saveMut.isPending || !draft.checkoutMinutes}
            className="ml-auto flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-brand-700 bg-brand-50 hover:bg-brand-100 border border-brand-200 rounded-lg disabled:opacity-50"
            title="Create today’s jobs will use these cleaning times and shift length"
          >
            <Save className="w-3.5 h-3.5" /> Save times as defaults
          </button>
        </div>
        {draft.stayoversTotal && (
          <p className="mt-2 text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">
            Using {draft.stayoversTotal} stayover rooms for every day, so room-level rotation is not shown. Clear the field to see the room-by-room plan.
          </p>
        )}
      </div>

      {propertyId && <RoomTimes propertyId={propertyId} shiftMinutes={plan?.settings.shiftMinutes} allowanceMinutes={plan?.settings.allowanceMinutes} />}

      {errorMessage && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{errorMessage}</div>
      )}

      {query.isLoading && <div className="text-sm text-slate-400">Calculating plan…</div>}

      {plan && (
        <>
          {plan.alerts.length === 0 ? (
            <div className="flex items-center gap-2 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">
              <CheckCircle2 className="w-4 h-4" /> Every day fits inside the shift with the current staffing.
            </div>
          ) : (
            <div className="rounded-xl border border-slate-100 bg-white shadow-sm p-4 space-y-2">
              <h2 className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Capacity alerts</h2>
              {plan.alerts.map((a: any, i: number) => (
                <div key={i} className={cn('flex items-start gap-2 text-sm rounded-lg px-3 py-2 border',
                  a.level === 'critical' ? 'bg-red-50 border-red-100 text-red-800' : 'bg-amber-50 border-amber-100 text-amber-800')}>
                  <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" /> {a.message}
                </div>
              ))}
            </div>
          )}

          <div className="bg-white rounded-xl border border-slate-100 shadow-sm overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
              <h2 className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Daily workload</h2>
              <span className="text-xs text-slate-400">
                Week total: {plan.totals.checkouts} check-outs · {plan.totals.stayovers} stayover services · {plan.totals.hours} h
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-xs text-slate-500 bg-slate-50/70">
                    <th className="text-left font-medium px-4 py-2">Day</th>
                    <th className="text-right font-medium px-3 py-2">Check-outs</th>
                    <th className="text-right font-medium px-3 py-2">Stayovers in-house</th>
                    <th className="text-right font-medium px-3 py-2" title="In-house stayovers that owe service x 3 / 7">Daily target</th>
                    <th className="text-right font-medium px-3 py-2">Services planned</th>
                    <th className="text-right font-medium px-3 py-2">Workload</th>
                    <th className="text-right font-medium px-3 py-2">Housekeepers</th>
                    <th className="text-right font-medium px-3 py-2">Avg per housekeeper</th>
                    <th className="text-center font-medium px-3 py-2">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {days.map((d, i) => (
                    <tr key={d.date} onClick={() => setSelectedDay(i)}
                      className={cn('border-t border-slate-50 cursor-pointer hover:bg-slate-50/60', i === selectedDay && 'bg-brand-50/40')}>
                      <td className="px-4 py-2 font-medium text-slate-800 whitespace-nowrap">{dayLabel(d.date)}</td>
                      <td className="px-3 py-1.5 text-right">
                        <input
                          inputMode="numeric"
                          aria-label={`Check-outs on ${d.date}`}
                          className="w-16 text-right rounded-md border border-slate-200 px-2 py-1 text-sm"
                          placeholder={String(d.checkoutCount)}
                          value={draft.checkouts[d.date] ?? ''}
                          onClick={e => e.stopPropagation()}
                          onChange={e => setOverride('checkouts', d.date, e.target.value)}
                        />
                      </td>
                      <td className="px-3 py-2 text-right text-slate-700">
                        {d.stayoverOccupied}
                        {d.stayoverOccupied !== d.stayoverEligible && <span className="text-xs text-slate-400"> ({d.stayoverEligible} owed)</span>}
                      </td>
                      <td className="px-3 py-2 text-right text-slate-700">{d.stayoverTarget}</td>
                      <td className="px-3 py-2 text-right text-slate-700">
                        {d.stayoverServiceCount}
                        {d.forcedStayoverCount > 0 && <span className="text-xs text-slate-400"> ({d.forcedStayoverCount} due)</span>}
                      </td>
                      <td className="px-3 py-2 text-right text-slate-700 whitespace-nowrap">{d.totalHours} h <span className="text-xs text-slate-400">({d.totalMinutes} min)</span></td>
                      <td className="px-3 py-1.5 text-right">
                        <input
                          inputMode="numeric"
                          aria-label={`Housekeepers on ${d.date}`}
                          className="w-14 text-right rounded-md border border-slate-200 px-2 py-1 text-sm"
                          placeholder={String(d.scheduledHousekeepers)}
                          value={draft.housekeepers[d.date] ?? ''}
                          onClick={e => e.stopPropagation()}
                          onChange={e => setOverride('housekeepers', d.date, e.target.value)}
                        />
                      </td>
                      <td className="px-3 py-2 text-right text-slate-700">{d.avgHoursPerHousekeeper === null ? '—' : `${d.avgHoursPerHousekeeper} h`}</td>
                      <td className="px-3 py-2 text-center">
                        <span className={cn('inline-block px-2 py-0.5 rounded-full text-xs font-semibold border', STATUS_STYLE[d.status])}>{STATUS_LABEL[d.status]}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {dirty && <div className="px-4 py-2 text-xs text-amber-700 bg-amber-50 border-t border-amber-100">You have unapplied changes. Press Recalculate.</div>}
          </div>

          {day && (
            <div className="bg-white rounded-xl border border-slate-100 shadow-sm p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <h2 className="text-xs font-semibold text-slate-500 uppercase tracking-wide flex items-center gap-2">
                  <Users className="w-3.5 h-3.5" /> Assignment sheet
                </h2>
                <div className="flex gap-1 flex-wrap">
                  {days.map((d, i) => (
                    <button key={d.date} onClick={() => setSelectedDay(i)}
                      className={cn('px-2.5 py-1 rounded-md text-xs font-medium border',
                        i === selectedDay ? 'bg-brand-600 text-white border-brand-600' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50')}>
                      {dayLabel(d.date)}
                    </button>
                  ))}
                </div>
              </div>
              {day.assignments.length === 0 ? (
                <p className="text-sm text-slate-500">No housekeepers are scheduled on {dayLabel(day.date)}. {day.totalHours > 0 && `${day.totalHours} h of cleaning is waiting for staff.`}</p>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  {day.assignments.map((a: any) => (
                    <div key={a.name} className="rounded-lg border border-slate-100 p-3">
                      <div className="flex items-center justify-between mb-2">
                        <div className="font-semibold text-sm text-slate-800">{a.name}</div>
                        <div className="text-xs text-slate-500">
                          <span className="text-amber-600 font-semibold">{a.checkouts} CO</span> · <span className="text-blue-600 font-semibold">{a.stayovers} SO</span> · {a.minutes} min ({a.hours} h)
                        </div>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden mb-2">
                        <div className={cn('h-full', a.minutes > plan.settings.shiftMinutes ? 'bg-red-500' : a.minutes > plan.settings.shiftMinutes - plan.settings.allowanceMinutes ? 'bg-amber-400' : 'bg-green-500')}
                          style={{ width: `${Math.min(100, (a.minutes / plan.settings.shiftMinutes) * 100)}%` }} />
                      </div>
                      {a.rooms.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {a.rooms.map((r: any) => (
                            <span key={r.type + r.number} className={cn('text-[11px] px-1.5 py-0.5 rounded font-semibold',
                              r.type === 'CO' ? 'bg-amber-100 text-amber-700' : 'bg-blue-100 text-blue-700')}>
                              {r.number}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-slate-400">Typed numbers in use: counts only, no room list.</p>
                      )}
                      {a.whatIf && <p className="text-[11px] text-amber-600 mt-1">Extra housekeeper from your what-if input, not on the schedule.</p>}
                    </div>
                  ))}
                </div>
              )}
              <p className="text-[11px] text-slate-400 mt-3">
                <span className="inline-block px-1.5 rounded bg-amber-100 text-amber-700 font-semibold mr-1">CO</span> check-out clean
                <span className="inline-block px-1.5 rounded bg-blue-100 text-blue-700 font-semibold mx-1 ml-3">SO</span> stayover service. Each housekeeper gets one run of rooms in room-number order, balanced by minutes.
              </p>
            </div>
          )}

          <div className="bg-white rounded-xl border border-slate-100 shadow-sm overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Room rotation tracker</h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  {plan.compliance.met} of {plan.compliance.stays} stays that owe service meet their rule this week
                  {plan.compliance.onRequestOnly > 0 && ` · ${plan.compliance.onRequestOnly} short stays (1–2 nights) are on request only`}
                </p>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-500">
                <input type="checkbox" checked={onlyServiced} onChange={e => setOnlyServiced(e.target.checked)} /> Hide rooms with nothing scheduled
              </label>
            </div>
            {plan.rotation.length === 0 ? (
              <p className="px-4 py-6 text-sm text-slate-500">
                {draft.stayoversTotal ? 'Room rotation is not available while a typed stayover total is in use.' : 'No occupied rooms or check-outs found for this week.'}
              </p>
            ) : (
              <div className="overflow-auto max-h-[28rem]">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-slate-50 z-10">
                    <tr className="text-slate-500">
                      <th className="text-left font-medium px-4 py-2">Room</th>
                      <th className="text-left font-medium px-2 py-2">Stay</th>
                      {days.map(d => <th key={d.date} className="font-medium px-2 py-2 whitespace-nowrap">{dayLabel(d.date)}</th>)}
                      <th className="font-medium px-3 py-2">Services</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rotationRows.map((r: any) => (
                      <tr key={r.roomId} className="border-t border-slate-50">
                        <td className="px-4 py-1.5 font-semibold text-slate-700">{r.number}</td>
                        <td className="px-2 py-1.5 text-slate-500 whitespace-nowrap">{r.nights === null ? 'Unknown' : `${r.nights} nt`}{r.onRequestOnly ? ' · on request' : ''}</td>
                        {r.marks.map((m: string, i: number) => (
                          <td key={i} className="px-2 py-1.5 text-center">
                            {m === 'CO' && <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-700 font-semibold">CO</span>}
                            {m === 'SO' && <span className="px-1.5 py-0.5 rounded bg-blue-100 text-blue-700 font-semibold">SO</span>}
                            {m === 'REQ' && <span className="text-slate-400">req</span>}
                            {m === 'STAY' && <span className="text-slate-300">•</span>}
                          </td>
                        ))}
                        <td className="px-3 py-1.5 text-center">
                          {r.nights === 0 ? '' : (
                            <span className={cn('font-semibold', r.planned >= r.required ? 'text-green-600' : 'text-red-600')}>{r.planned}/{r.required}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {(plan.assumptions.roomsWithoutServiceHistory > 0 || plan.assumptions.unknownDeparture > 0) && (
            <div className="text-xs text-slate-500 bg-slate-50 border border-slate-100 rounded-xl px-4 py-3 space-y-1">
              {plan.assumptions.roomsWithoutServiceHistory > 0 && (
                <p>{plan.assumptions.roomsWithoutServiceHistory} in-house rooms have no completed service on record. Their first services are staggered over the next three days so the work spreads evenly instead of landing on one day.</p>
              )}
              {plan.assumptions.unknownDeparture > 0 && (
                <p>{plan.assumptions.unknownDeparture} occupied rooms have no reservation, so their departure date is unknown. They are planned as long stays (3 services per week) and have no check-out forecast.</p>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
