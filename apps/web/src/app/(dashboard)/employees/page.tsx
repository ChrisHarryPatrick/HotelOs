'use client';
import { useState, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from '@/store/auth';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { Users, Clock, ChevronLeft, ChevronRight, X, Plus, Calendar, Pencil, KeyRound, Copy, CalendarOff } from 'lucide-react';
import { toast } from 'sonner';
import { LoginModal } from '@/components/employees/LoginModal';
import { CopyScheduleModal } from '@/components/employees/CopyScheduleModal';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DEPARTMENTS = ['HOUSEKEEPING', 'MAINTENANCE', 'FRONT_DESK', 'FOOD_BEVERAGE', 'MANAGEMENT', 'SECURITY', 'OTHER'];
const EMP_TYPES = ['FULL_TIME', 'PART_TIME', 'TEMPORARY', 'CONTRACT'];

function getWeekDates(offset = 0) {
  const now = new Date();
  const sun = new Date(now);
  sun.setDate(now.getDate() - now.getDay() + offset * 7);
  sun.setHours(0, 0, 0, 0);
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(sun);
    d.setDate(sun.getDate() + i);
    return d;
  });
}

function dateKey(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function fmtTime(iso: string) { return new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }); }
function fmtHeaderDate(d: Date) { return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); }
const fmtClock = (t: string) => new Date(`2000-01-01T${t}:00`).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const hrs = (m: number) => `${Math.round((m / 60) * 10) / 10}`;
function isToday(d: Date) { return dateKey(d) === dateKey(new Date()); }

function AddEmployeeModal({ propertyId, orgId, onClose }: { propertyId: string; orgId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({ firstName: '', lastName: '', jobRole: 'Housekeeper', department: 'HOUSEKEEPING', employmentType: 'FULL_TIME', email: '', phone: '' });
  const mut = useMutation({
    mutationFn: (data: any) => api.post(`/properties/${propertyId}/employees`, data).then(r => r.data),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['employees'] }); toast.success('Employee added'); onClose(); },
    onError: () => toast.error('Failed to add employee'),
  });

  const set = (k: string, v: string) => setForm(f => ({ ...f, [k]: v }));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md mx-4 p-6" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-5">
          <h2 className="text-lg font-semibold text-slate-900">Add Employee</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600"><X className="w-5 h-5" /></button>
        </div>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">First Name *</label>
              <input value={form.firstName} onChange={e => set('firstName', e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500" placeholder="Maria" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Last Name *</label>
              <input value={form.lastName} onChange={e => set('lastName', e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500" placeholder="Santos" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">Job Role</label>
            <input value={form.jobRole} onChange={e => set('jobRole', e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500" placeholder="Housekeeper" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Department</label>
              <select value={form.department} onChange={e => set('department', e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500">
                {DEPARTMENTS.map(d => <option key={d} value={d}>{d.replace(/_/g, ' ')}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Employment</label>
              <select value={form.employmentType} onChange={e => set('employmentType', e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500">
                {EMP_TYPES.map(t => <option key={t} value={t}>{t.replace(/_/g, ' ')}</option>)}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Email</label>
              <input type="email" value={form.email} onChange={e => set('email', e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500" placeholder="optional" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Phone</label>
              <input value={form.phone} onChange={e => set('phone', e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500" placeholder="optional" />
            </div>
          </div>
        </div>
        <div className="flex gap-3 mt-6">
          <button onClick={onClose} className="flex-1 px-4 py-2 text-sm border border-slate-200 rounded-lg hover:bg-slate-50 transition">Cancel</button>
          <button
            disabled={!form.firstName || !form.lastName || mut.isPending}
            onClick={() => mut.mutate({ ...form, organizationId: orgId })}
            className="flex-1 px-4 py-2 text-sm bg-brand-600 hover:bg-brand-700 text-white rounded-lg transition disabled:opacity-50"
          >
            {mut.isPending ? 'Adding…' : 'Add Employee'}
          </button>
        </div>
      </div>
    </div>
  );
}

function ScheduleModal({ employee, date, existing, propertyId, onClose, standardMinutes, weeklyLimit, otherWeekMinutes, defaultStart, defaultEnd, lunchMinutes }: {
  employee: any; date: Date; existing: any; propertyId: string; onClose: () => void; standardMinutes: number; weeklyLimit: number; otherWeekMinutes: number; defaultStart: string; defaultEnd: string; lunchMinutes: number;
}) {
  const qc = useQueryClient();
  const dateStr = dateKey(date);
  const isHousekeeping = employee.department === 'HOUSEKEEPING';
  const deptLabel = employee.department === 'MAINTENANCE' ? 'Maintenance' : String(employee.department ?? '').replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c: string) => c.toUpperCase());
  const [shiftType, setShiftType] = useState<'HOUSEKEEPING' | 'LAUNDRY'>(
    existing?.notes === 'LAUNDRY' ? 'LAUNDRY' : 'HOUSEKEEPING'
  );
  const [start, setStart] = useState(existing ? new Date(existing.shiftStart).toTimeString().slice(0, 5) : defaultStart);
  const [end, setEnd] = useState(existing ? new Date(existing.shiftEnd).toTimeString().slice(0, 5) : defaultEnd);

  const mins = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  const elapsed = start && end ? (mins(end) - mins(start) + 1440) % 1440 : 0;
  const lunch = elapsed > 300 && existing?.breakStart == null ? lunchMinutes : 0;
  const shiftMinutes = Math.max(0, elapsed - lunch);
  const weekMinutes = otherWeekMinutes + shiftMinutes;
  const dayOver = Math.max(0, shiftMinutes - standardMinutes);
  const weekOver = Math.max(0, weekMinutes - weeklyLimit);

  const toIso = (timeStr: string) => { const [h, m] = timeStr.split(':'); const d = new Date(date); d.setHours(+h, +m, 0, 0); return d.toISOString(); };

  const saveMut = useMutation({
    mutationFn: () => api.post(`/properties/${propertyId}/schedules/employee/${employee.id}`, {
      date: dateStr, shiftStart: toIso(start), shiftEnd: toIso(end), status: 'SCHEDULED',
      notes: isHousekeeping && shiftType === 'LAUNDRY' ? 'LAUNDRY' : null,
    }).then(r => r.data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['week-schedules'] });
      qc.refetchQueries({ queryKey: ['week-schedules'] });
      toast.success('Schedule saved');
      onClose();
    },
    onError: (err: any) => toast.error(err?.response?.data?.message ?? 'Failed to save schedule'),
  });

  const delMut = useMutation({
    mutationFn: () => api.delete(`/properties/${propertyId}/schedules/${existing.id}`).then(r => r.data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['week-schedules'] });
      qc.refetchQueries({ queryKey: ['week-schedules'] });
      toast.success('Schedule removed');
      onClose();
    },
    onError: (err: any) => toast.error(err?.response?.data?.message ?? 'Failed to remove schedule'),
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm mx-4 p-6" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-1">
          <h2 className="text-base font-semibold text-slate-900">{employee.firstName} {employee.lastName}</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600"><X className="w-4 h-4" /></button>
        </div>
        <p className="text-xs text-slate-400 mb-4">{date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</p>

        {isHousekeeping ? (
        <div className="mb-4">
          <label className="block text-xs font-medium text-slate-500 mb-2">Shift Type</label>
          <div className="flex gap-2">
            {(['HOUSEKEEPING', 'LAUNDRY'] as const).map(t => (
              <button
                key={t}
                onClick={() => setShiftType(t)}
                className={cn(
                  'flex-1 py-2 text-sm font-medium rounded-lg border transition',
                  shiftType === t
                    ? t === 'LAUNDRY' ? 'bg-sky-100 border-sky-300 text-sky-700' : 'bg-brand-100 border-brand-300 text-brand-700'
                    : 'border-slate-200 text-slate-500 hover:bg-slate-50'
                )}
              >
                {t === 'LAUNDRY' ? '🧺 Laundry' : '🛏 Housekeeping'}
              </button>
            ))}
          </div>
          {shiftType === 'LAUNDRY' && (
            <p className="text-xs text-sky-600 mt-1.5">This person will not be assigned rooms today</p>
          )}
        </div>

        ) : (
          <div className={cn('mb-4 rounded-lg border px-3 py-2 text-sm font-medium', employee.department === 'MAINTENANCE' ? 'border-violet-200 bg-violet-50 text-violet-700' : 'border-slate-200 bg-slate-50 text-slate-600')}>
            {employee.department === 'MAINTENANCE' ? '🔧' : '🗓'} {deptLabel} shift
            <p className="mt-0.5 text-xs font-normal opacity-80">{employee.department === 'MAINTENANCE' ? 'They will see this on their Schedule tab in the maintenance app.' : 'Shown on the weekly schedule.'}</p>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 mb-5">
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">Shift Start</label>
            <input type="time" value={start} onChange={e => setStart(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">Shift End</label>
            <input type="time" value={end} onChange={e => setEnd(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500" />
          </div>
        </div>
        {elapsed > 0 && (
          <div className={cn('mb-4 rounded-lg p-2.5 text-xs', dayOver > 0 || weekOver > 0 ? 'bg-orange-50 text-orange-800' : weekMinutes >= weeklyLimit - 240 ? 'bg-amber-50 text-amber-800' : 'bg-slate-50 text-slate-500')} aria-live="polite">
            <div>{hrs(elapsed)} h shift{lunch > 0 ? `, ${lunch} min lunch = ${hrs(shiftMinutes)} h paid` : ''}{dayOver > 0 ? `. That is ${hrs(dayOver)} h more than the standard ${hrs(standardMinutes)} h day (overtime)` : ''}.</div>
            <div className="mt-0.5">This week: {hrs(weekMinutes)} h of {hrs(weeklyLimit)} h{weekOver > 0 ? `. ${hrs(weekOver)} h would be weekly overtime.` : weekMinutes >= weeklyLimit - 240 ? ', close to the limit.' : '.'}</div>
          </div>
        )}
        <div className="flex gap-2">
          {existing && (
            <button onClick={() => delMut.mutate()} disabled={delMut.isPending} className="px-3 py-2 text-sm text-red-600 border border-red-200 rounded-lg hover:bg-red-50 transition disabled:opacity-50">
              Remove
            </button>
          )}
          <button onClick={onClose} className="flex-1 px-3 py-2 text-sm border border-slate-200 rounded-lg hover:bg-slate-50 transition">Cancel</button>
          <button onClick={() => saveMut.mutate()} disabled={saveMut.isPending} className="flex-1 px-3 py-2 text-sm bg-brand-600 hover:bg-brand-700 text-white rounded-lg transition disabled:opacity-50">
            {saveMut.isPending ? 'Saving…' : existing ? 'Update' : 'Schedule'}
          </button>
        </div>
      </div>
    </div>
  );
}

function ShiftRulesModal({ propertyId, rules, onClose }: { propertyId: string; rules: any; onClose: () => void }) {
  const qc = useQueryClient();
  const [startTime, setStart] = useState<string>(rules.startTime ?? '09:00');
  const [endTime, setEnd] = useState<string>(rules.endTime ?? '17:30');
  const [lunch, setLunch] = useState<string>(String(rules.lunchMinutes ?? 30));
  const m = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const elapsed = startTime && endTime ? (m(endTime) - m(startTime) + 1440) % 1440 : 0;
  const lunchN = Number(lunch);
  const paid = elapsed - (Number.isFinite(lunchN) ? lunchN : 0);
  const valid = !!startTime && !!endTime && startTime !== endTime && lunch !== '' && Number.isInteger(lunchN) && lunchN >= 0 && lunchN <= 120 && paid >= 60;
  const mut = useMutation({
    mutationFn: () => api.put(`/properties/${propertyId}/schedules/rules`, { startTime, endTime, lunchMinutes: lunchN }).then(r => r.data),
    onSuccess: () => { for (const k of ['week-schedules', 'hk-schedule']) qc.invalidateQueries({ queryKey: [k] }); toast.success('Standard shift saved'); onClose(); },
    onError: (e: any) => toast.error(e?.response?.data?.message ?? 'Could not save.'),
  });
  const inp = 'w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500';
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="max-h-[90vh] w-full max-w-md space-y-4 overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between"><h2 className="text-base font-semibold text-slate-900">Standard shift and lunch</h2><button onClick={onClose} aria-label="Close"><X className="h-4 w-4 text-slate-400" /></button></div>
        <p className="text-xs text-slate-500">New shifts start with these times. The unpaid lunch comes off shifts longer than five hours, and a day longer than the standard paid day counts as overtime.</p>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="mb-1 block text-xs font-medium text-slate-500">Shift starts</label><input type="time" value={startTime} onChange={e => setStart(e.target.value)} className={inp} /></div>
          <div><label className="mb-1 block text-xs font-medium text-slate-500">Shift ends</label><input type="time" value={endTime} onChange={e => setEnd(e.target.value)} className={inp} /></div>
        </div>
        <div><label className="mb-1 block text-xs font-medium text-slate-500">Unpaid lunch (minutes)</label><input type="number" min={0} max={120} step={5} value={lunch} onChange={e => setLunch(e.target.value)} className={inp} /></div>
        <div className="rounded-lg bg-slate-50 p-2.5 text-xs text-slate-600" aria-live="polite">{valid ? `${hrs(elapsed)} h on site, less ${lunchN} min lunch = ${hrs(paid)} paid hours a day. Overtime starts beyond that, or past 40 h in a week.` : 'Check the times and lunch length (0 to 120 minutes, leaving at least one paid hour).'}</div>
        <div className="flex gap-2">
          <button onClick={onClose} className="flex-1 rounded-lg border border-slate-200 py-2 text-sm text-slate-600">Cancel</button>
          <button disabled={!valid || mut.isPending} onClick={() => mut.mutate()} className="flex-1 rounded-lg bg-brand-600 py-2 text-sm font-medium text-white disabled:opacity-50">{mut.isPending ? 'Saving…' : 'Save'}</button>
        </div>
        <ExistingShifts propertyId={propertyId} savedRules={rules} dirty={startTime !== rules.startTime || endTime !== rules.endTime || lunchN !== rules.lunchMinutes} />
      </div>
    </div>
  );
}

// Shifts already on the schedule keep their old times until the manager moves them. This previews and applies that, a range at a time.
function ExistingShifts({ propertyId, savedRules, dirty }: { propertyId: string; savedRules: any; dirty: boolean }) {
  const qc = useQueryClient();
  const todayStr = dateKey(new Date());
  const [from, setFrom] = useState(todayStr);
  const [to, setTo] = useState(dateKey(new Date(Date.now() + 27 * 86_400_000)));
  const [preview, setPreview] = useState<any | null>(null);
  const [skip, setSkip] = useState<Set<string>>(new Set());
  const time = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const day = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });

  const look = useMutation({
    mutationFn: () => api.post(`/properties/${propertyId}/schedules/standard-hours`, { from, to, dryRun: true }).then(r => r.data),
    onSuccess: d => { setPreview(d); setSkip(new Set()); },
    onError: (e: any) => toast.error(e?.response?.data?.message ?? 'Could not check the schedule.'),
  });
  const apply = useMutation({
    mutationFn: () => api.post(`/properties/${propertyId}/schedules/standard-hours`, { from, to, ids: preview.shifts.map((s: any) => s.id).filter((id: string) => !skip.has(id)) }).then(r => r.data),
    onSuccess: d => { toast.success(`${d.changed} shift${d.changed === 1 ? '' : 's'} moved to ${fmtClock(d.standardStart)} – ${fmtClock(d.standardEnd)}`); for (const k of ['week-schedules', 'hk-schedule', 'employees']) qc.invalidateQueries({ queryKey: [k] }); setPreview(null); },
    onError: (e: any) => toast.error(e?.response?.data?.message ?? 'Could not change the shifts.'),
  });
  const chosen = preview ? preview.shifts.filter((s: any) => !skip.has(s.id)).length : 0;
  const inp = 'w-full px-2 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500';

  return (
    <div className="border-t border-slate-100 pt-4">
      <h3 className="text-sm font-semibold text-slate-800">Shifts already on the schedule</h3>
      <p className="mt-0.5 text-xs text-slate-500">Shifts you scheduled earlier keep their old times (for example 8:00 AM – 4:00 PM). Move them to {fmtClock(savedRules.startTime)} – {fmtClock(savedRules.endTime)} here. Past days are never changed.</p>
      {dirty && <p className="mt-1 rounded bg-amber-50 p-1.5 text-xs text-amber-800">You have unsaved changes above. Save them first; this uses the saved hours.</p>}
      <div className="mt-2 grid grid-cols-2 gap-2">
        <div><label className="mb-0.5 block text-xs text-slate-500">From</label><input type="date" min={todayStr} value={from} onChange={e => { setFrom(e.target.value); setPreview(null); }} className={inp} /></div>
        <div><label className="mb-0.5 block text-xs text-slate-500">To</label><input type="date" min={from} value={to} onChange={e => { setTo(e.target.value); setPreview(null); }} className={inp} /></div>
      </div>
      <button disabled={look.isPending || !from || !to || dirty} onClick={() => look.mutate()} className="mt-2 w-full rounded-lg border border-slate-200 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50">{look.isPending ? 'Checking…' : 'See which shifts would change'}</button>
      {preview && (
        <div className="mt-2 space-y-2">
          <p className="text-xs text-slate-600" aria-live="polite">
            {preview.shifts.length === 0 ? 'Every shift in that range already runs the standard hours.' : `${preview.shifts.length} shift${preview.shifts.length === 1 ? '' : 's'} would change.`}
            {preview.alreadyStandard > 0 && ` ${preview.alreadyStandard} already standard.`}
            {preview.leftAloneBecauseOfBreak > 0 && ` ${preview.leftAloneBecauseOfBreak} left alone because a break is recorded on them.`}
          </p>
          {preview.shifts.length > 0 && (
            <ul className="max-h-48 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-100 text-xs">
              {preview.shifts.map((s: any) => (
                <li key={s.id}>
                  <label className="flex cursor-pointer items-center gap-2 px-2 py-1.5 hover:bg-slate-50">
                    <input type="checkbox" checked={!skip.has(s.id)} onChange={() => setSkip(prev => { const n = new Set(prev); n.has(s.id) ? n.delete(s.id) : n.add(s.id); return n; })} />
                    <span className="min-w-0 flex-1"><span className="block truncate font-medium text-slate-700">{s.employee}</span><span className="block text-slate-400">{day(s.date)}</span></span>
                    <span className="whitespace-nowrap text-slate-500">{time(s.oldStart)}–{time(s.oldEnd)} → <span className="font-medium text-slate-800">{time(s.newStart)}–{time(s.newEnd)}</span></span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          {preview.shifts.length > 0 && <button disabled={chosen === 0 || apply.isPending} onClick={() => apply.mutate()} className="w-full rounded-lg bg-brand-600 py-2 text-sm font-medium text-white disabled:opacity-50">{apply.isPending ? 'Changing…' : `Change ${chosen} shift${chosen === 1 ? '' : 's'}`}</button>}
          <p className="text-xs text-slate-400">Untick anyone who should keep their own hours, such as someone on an earlier or longer shift.</p>
        </div>
      )}
    </div>
  );
}

export default function EmployeesPage() {
  const user = useAuthStore(s => s.user);
  const propertyId = user?.propertyId;
  const [tab, setTab] = useState<'list' | 'schedule'>('list');
  const [weekOffset, setWeekOffset] = useState(0);
  const [showAddEmp, setShowAddEmp] = useState(false);
  const [scheduleModal, setScheduleModal] = useState<{ employee: any; date: Date; existing: any } | null>(null);
  const [schedDept, setSchedDept] = useState<string>('ALL');
  const [editEmp, setEditEmp] = useState<any>(null);
  const [loginEmp, setLoginEmp] = useState<any>(null);
  const [copyOpen, setCopyOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const qc = useQueryClient();

  const weekDates = useMemo(() => getWeekDates(weekOffset), [weekOffset]);
  const weekStart = dateKey(weekDates[0]);
  const weekEnd = dateKey(weekDates[6]);

  const { data: employees = [], isLoading } = useQuery({
    queryKey: ['employees', propertyId],
    queryFn: () => api.get(`/properties/${propertyId}/employees`).then(r => r.data),
    enabled: !!propertyId,
  });

  const { data: weekData } = useQuery({
    queryKey: ['week-schedules', propertyId, weekStart, weekEnd],
    queryFn: () => api.get(`/properties/${propertyId}/schedules/week`, { params: { start: weekStart } }).then(r => r.data),
    enabled: !!propertyId && tab === 'schedule',
    staleTime: 0,
  });
  const weekSchedules: any[] = weekData?.schedules ?? [];
  const weekByEmployee: Record<string, { workedMinutes: number; overtimeMinutes: number; weeklyOvertimeMinutes: number; longShifts: number; level: 'ok' | 'near' | 'overtime' }> = weekData?.employees ?? {};
  const rules = weekData?.rules ?? { standardShiftMinutes: 480, weeklyLimitMinutes: 2400, startTime: '09:00', endTime: '17:30', lunchMinutes: 30 };

  // Time off in this week (approved and waiting), so the grid can show it
  const { data: weekLeave = [] } = useQuery({
    queryKey: ['leave-between', propertyId, weekStart, weekEnd],
    queryFn: () => api.get(`/properties/${propertyId}/leave/between`, { params: { from: weekStart, to: weekEnd } }).then(r => r.data),
    enabled: !!propertyId && tab === 'schedule',
  });
  const leaveFor = (employeeId: string, key: string): any[] => weekLeave.filter((l: any) => l.employee.id === employeeId && l.startDate <= key && l.endDate >= key);

  const scheduleMap = useMemo(() => {
    const map: Record<string, Record<string, any>> = {};
    for (const s of weekSchedules) {
      if (!map[s.employeeId]) map[s.employeeId] = {};
      const key = (s.date as string).slice(0, 10);
      map[s.employeeId][key] = s;
    }
    return map;
  }, [weekSchedules]);

  const scheduledEmployees = schedDept === 'ALL'
    ? employees
    : employees.filter((e: any) => e.department === schedDept);

  const deptOptions: string[] = ['ALL', ...Array.from(new Set<string>(employees.map((e: any) => e.department as string))).sort()];

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Employees</h1>
          <p className="text-slate-500 text-sm mt-0.5">{employees.length} staff members</p>
        </div>
        <button onClick={() => setShowAddEmp(true)} className="flex items-center gap-2 px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium rounded-lg transition">
          <Plus className="w-4 h-4" /> Add Employee
        </button>
      </div>

      <div className="flex gap-1 bg-slate-100 p-1 rounded-lg w-fit">
        {(['list', 'schedule'] as const).map(t => (
          <button key={t} onClick={() => setTab(t)} className={cn('px-4 py-1.5 text-sm font-medium rounded-md transition capitalize', tab === t ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700')}>
            {t === 'list' ? 'Staff List' : 'Weekly Schedule'}
          </button>
        ))}
      </div>

      {tab === 'list' && (
        <div>
          {isLoading ? (
            <div className="space-y-3">{[...Array(4)].map((_, i) => <div key={i} className="h-16 bg-slate-100 rounded-xl animate-pulse" />)}</div>
          ) : employees.length === 0 ? (
            <div className="text-center py-16 text-slate-400">
              <Users className="w-10 h-10 mx-auto mb-3 opacity-30" />
              <p className="mb-3">No employees yet</p>
              <button onClick={() => setShowAddEmp(true)} className="text-brand-600 text-sm hover:underline">Add your first employee</button>
            </div>
          ) : (
            Object.entries(
              employees.reduce((acc: any, e: any) => { if (!acc[e.department]) acc[e.department] = []; acc[e.department].push(e); return acc; }, {})
            ).map(([dept, emps]: [string, any]) => (
              <div key={dept} className="bg-white rounded-xl border border-slate-100 shadow-sm mb-4">
                <div className="px-5 py-3 border-b border-slate-50 flex items-center gap-2">
                  <Users className="w-4 h-4 text-brand-500" />
                  <span className="font-semibold text-slate-700 text-sm">{dept.replace(/_/g, ' ')}</span>
                  <span className="text-xs text-slate-400 ml-1">{emps.length}</span>
                </div>
                <div className="divide-y divide-slate-50">
                  {emps.map((emp: any) => {
                    const schedule = emp.schedules?.[0];
                    return (
                      <div key={emp.id} className="flex items-center gap-4 px-5 py-3.5 hover:bg-slate-50 transition">
                        <div className="w-9 h-9 rounded-full bg-brand-100 text-brand-700 flex items-center justify-center text-sm font-semibold flex-shrink-0">
                          {emp.firstName[0]}{emp.lastName[0]}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="font-medium text-slate-800 text-sm">{emp.firstName} {emp.lastName}</div>
                          <div className="text-xs text-slate-500 mt-0.5">{emp.jobRole}</div>
                        </div>
                        <div className="flex items-center gap-4 text-xs text-slate-400 flex-shrink-0">
                          {schedule ? (
                            <div className="flex items-center gap-1 text-green-600">
                              <Clock className="w-3 h-3" />
                              <span>{fmtTime(schedule.shiftStart)} – {fmtTime(schedule.shiftEnd)}</span>
                            </div>
                          ) : (
                            <span className="text-slate-300">Not scheduled today</span>
                          )}
                          <span className={cn('px-2 py-0.5 rounded-full font-medium', emp.status === 'ACTIVE' ? 'bg-green-100 text-green-700' : 'bg-slate-100 text-slate-500')}>
                            {emp.status}
                          </span>
                          {['HOUSEKEEPING', 'MAINTENANCE'].includes(emp.department) && emp.status === 'ACTIVE' && (
                            <button onClick={() => setLoginEmp(emp)} className={cn('flex items-center gap-1 px-2 py-0.5 rounded-full font-medium transition', emp.account ? (emp.account.status === 'active' ? 'bg-brand-50 text-brand-700 hover:bg-brand-100' : 'bg-slate-100 text-slate-500 hover:bg-slate-200') : 'border border-dashed border-slate-300 text-slate-500 hover:bg-slate-50')} title="App login">
                              <KeyRound className="w-3 h-3" />{emp.account ? (emp.account.status === 'active' ? 'Login' : 'Login off') : 'Create login'}
                            </button>
                          )}
                          <button onClick={() => setEditEmp(emp)} className="p-1 hover:bg-slate-100 rounded transition" title="Edit role">
                            <Pencil className="w-3 h-3 text-slate-400" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'schedule' && (
        <div className="bg-white rounded-xl border border-slate-100 shadow-sm overflow-hidden">
          <div className="flex items-center gap-2 px-5 py-2.5 border-b border-slate-100 overflow-x-auto">
            {deptOptions.map(d => (
              <button key={d} onClick={() => setSchedDept(d)}
                className={cn('px-3 py-1 rounded-full text-xs font-medium whitespace-nowrap transition', schedDept === d ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200')}>
                {d === 'ALL' ? 'All Departments' : d.replace(/_/g, ' ')}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between px-5 py-3 border-b border-slate-100">
            <button onClick={() => setWeekOffset(w => w - 1)} className="p-1.5 hover:bg-slate-100 rounded-lg transition">
              <ChevronLeft className="w-4 h-4 text-slate-500" />
            </button>
            <div className="text-sm font-medium text-slate-700">
              {weekDates[0].toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} – {weekDates[6].toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
              {weekOffset === 0 && <span className="ml-2 text-xs text-brand-500 font-normal">This week</span>}
              {weekData?.summary?.inOvertime > 0 && <span className="ml-2 rounded-full bg-orange-100 px-2 py-0.5 text-xs font-medium text-orange-800">{weekData.summary.inOvertime} in overtime</span>}
              {weekData?.summary?.nearLimit > 0 && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">{weekData.summary.nearLimit} near 40 h</span>}
            </div>
            <div className="flex items-center gap-2">
              <button onClick={() => setRulesOpen(true)} className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50" title="The standard shift and unpaid lunch, used to work out paid hours and overtime">
                <Clock className="h-3.5 w-3.5" /> {rules.startTime && fmtClock(rules.startTime)} – {rules.endTime && fmtClock(rules.endTime)} · {rules.lunchMinutes} min lunch
              </button>
              <button onClick={() => setCopyOpen(true)} className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50" title="Repeat this week's schedule on later weeks or a whole month">
                <Copy className="h-3.5 w-3.5" /> Copy forward
              </button>
              <button onClick={() => setWeekOffset(w => w + 1)} className="p-1.5 hover:bg-slate-100 rounded-lg transition">
                <ChevronRight className="w-4 h-4 text-slate-500" />
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[700px]">
              <thead>
                <tr className="border-b border-slate-100">
                  <th className="text-left px-4 py-2.5 text-xs font-medium text-slate-500 w-44">Employee</th>
                  {weekDates.map((d, i) => (
                    <th key={i} className={cn('text-center px-2 py-2.5 text-xs font-medium', isToday(d) ? 'text-brand-600' : 'text-slate-500')}>
                      <div>{DAYS[i]}</div>
                      <div className={cn('text-xs font-normal mt-0.5', isToday(d) ? 'text-brand-400' : 'text-slate-400')}>{fmtHeaderDate(d)}</div>
                    </th>
                  ))}
                  <th className="px-3 py-2.5 text-center text-xs font-medium text-slate-500" title="Scheduled hours this week. Over 40 h is overtime.">Week</th>
                </tr>
              </thead>
              <tbody>
                {scheduledEmployees.length === 0 ? (
                  <tr><td colSpan={9} className="text-center py-10 text-slate-400 text-sm">No staff in this department</td></tr>
                ) : scheduledEmployees.map((emp: any) => (
                  <tr key={emp.id} className="border-b border-slate-50 hover:bg-slate-50/50">
                    <td className="px-4 py-2">
                      <div className="flex items-center gap-2">
                        <div className={cn('w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold flex-shrink-0', emp.jobRole?.toLowerCase().includes('laundry') ? 'bg-sky-100 text-sky-700' : 'bg-brand-100 text-brand-700')}>
                          {emp.firstName[0]}{emp.lastName[0]}
                        </div>
                        <div>
                          <div className="font-medium text-slate-800 text-xs">{emp.firstName} {emp.lastName}</div>
                          <div className={cn('text-xs', emp.jobRole?.toLowerCase().includes('laundry') ? 'text-sky-500 font-medium' : 'text-slate-400')}>{emp.jobRole}</div>
                        </div>
                      </div>
                    </td>
                    {weekDates.map((d, i) => {
                      const key = dateKey(d);
                      const sched = scheduleMap[emp.id]?.[key];
                      const leaves = leaveFor(emp.id, key);
                      const off = leaves.find(l => l.status === 'APPROVED' && l.allDay);
                      const part = leaves.find(l => l.status === 'APPROVED' && !l.allDay);
                      const waiting = leaves.find(l => l.status === 'PENDING');
                      if (off) {
                        return (
                          <td key={i} className="px-1 py-1.5 text-center">
                            <button onClick={() => toast.info(`${emp.firstName} has approved time off (${off.reason}). Cancel it on the Time Off page if they should work.`)}
                              className="w-full rounded-lg border border-amber-200 bg-amber-50 px-1 py-1.5 text-xs text-amber-700" title={off.reason}>
                              <CalendarOff className="mx-auto mb-0.5 h-3 w-3" />Off
                            </button>
                          </td>
                        );
                      }
                      return (
                        <td key={i} className="px-1 py-1.5 text-center">
                          <button
                            onClick={() => setScheduleModal({ employee: emp, date: d, existing: sched ?? null })}
                            className={cn(
                              'relative w-full rounded-lg py-1.5 px-1 text-xs transition border',
                              isToday(d) ? 'ring-1 ring-brand-200' : '',
                              sched
                                ? sched.hours?.overtimeMinutes > 0
                                  ? 'bg-orange-50 border-orange-300 text-orange-800 hover:bg-orange-100'
                                  : sched.notes === 'LAUNDRY'
                                    ? 'bg-sky-50 border-sky-200 text-sky-700 hover:bg-sky-100'
                                    : emp.department === 'MAINTENANCE'
                                      ? 'bg-violet-50 border-violet-200 text-violet-700 hover:bg-violet-100'
                                      : 'bg-green-50 border-green-200 text-green-700 hover:bg-green-100'
                                : 'border-dashed border-slate-200 text-slate-300 hover:border-brand-300 hover:text-brand-400 hover:bg-brand-50/50'
                            )}
                          >
                            {sched ? (
                              sched.notes === 'LAUNDRY' ? (
                                <span className="block leading-tight font-medium">🧺<br /><span className="text-[9px]">{fmtTime(sched.shiftStart)}</span></span>
                              ) : (
                                <span className="block leading-tight">
                                  {fmtTime(sched.shiftStart)}<br />{fmtTime(sched.shiftEnd)}
                                </span>
                              )
                            ) : (
                              <Plus className="w-3 h-3 mx-auto opacity-50" />
                            )}
                            {sched?.hours?.overtimeMinutes > 0 && (
                              <span className="mt-0.5 block rounded bg-orange-500 px-1 text-[9px] font-bold leading-4 text-white" title={sched.hours.reason === 'weekly' ? `Over 40 hours this week: ${hrs(sched.hours.overtimeMinutes)} h overtime` : `${hrs(sched.hours.workedMinutes)} h shift, ${hrs(sched.hours.overtimeMinutes)} h beyond the standard ${hrs(rules.standardShiftMinutes)} h`}>
                                OT +{hrs(sched.hours.overtimeMinutes)}h
                              </span>
                            )}
                            {(part || waiting) && (
                              <span className={cn('absolute -right-1 -top-1 rounded-full px-1 text-[9px] font-bold leading-4 text-white', part ? 'bg-amber-500' : 'bg-slate-400')}
                                title={part ? `Time off ${part.startTime}-${part.endTime}: ${part.reason}` : `Time off waiting for approval: ${waiting.reason}`}>
                                {part ? 'part' : '?'}
                              </span>
                            )}
                          </button>
                        </td>
                      );
                    })}
                    {(() => {
                      const w = weekByEmployee[emp.id];
                      return (
                        <td className="px-3 py-1.5 text-center whitespace-nowrap">
                          {w ? (
                            <span className={cn('inline-block rounded-full px-2 py-0.5 text-xs font-medium', w.level === 'overtime' ? 'bg-orange-100 text-orange-800' : w.level === 'near' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600')}
                              title={w.weeklyOvertimeMinutes > 0 ? `${hrs(w.weeklyOvertimeMinutes)} h over 40 this week` : w.longShifts > 0 ? `${w.longShifts} shift${w.longShifts > 1 ? 's' : ''} longer than the standard ${hrs(rules.standardShiftMinutes)} h` : w.level === 'near' ? 'Close to 40 hours' : undefined}>
                              {hrs(w.workedMinutes)} h{w.level === 'overtime' ? ` · OT ${hrs(w.overtimeMinutes)}h` : ''}
                            </span>
                          ) : <span className="text-slate-300">–</span>}
                        </td>
                      );
                    })()}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="px-5 py-2.5 bg-slate-50 border-t border-slate-100 flex items-center gap-4 text-xs text-slate-400 flex-wrap">
            <div className="flex items-center gap-1.5"><div className="w-3 h-3 rounded bg-green-100 border border-green-200" /> Housekeeping shift</div>
            <div className="flex items-center gap-1.5"><div className="w-3 h-3 rounded bg-violet-100 border border-violet-200" /> Maintenance shift</div>
            <div className="flex items-center gap-1.5"><div className="w-3 h-3 rounded bg-sky-100 border border-sky-200" /> Laundry shift</div>
            <div className="flex items-center gap-1.5"><div className="w-3 h-3 rounded bg-orange-100 border border-orange-300" /> Overtime (longer than {hrs(rules.standardShiftMinutes)} h, or past 40 h in the week)</div>
            <div className="flex items-center gap-1.5"><div className="w-3 h-3 rounded border border-dashed border-slate-300" /> Click to schedule</div>
            <div className="flex items-center gap-1.5"><div className="w-3 h-3 rounded bg-amber-50 border border-amber-200" /> Approved time off</div>
            <div className="flex items-center gap-1.5"><span className="rounded-full bg-slate-400 px-1 text-[9px] font-bold text-white">?</span> Time off waiting</div>
            <div className="flex items-center gap-1.5"><Calendar className="w-3 h-3 text-brand-400" /><span className="text-brand-400">Today</span></div>
          </div>
        </div>
      )}

      {showAddEmp && propertyId && (
        <AddEmployeeModal propertyId={propertyId} orgId={user?.organizationId ?? ''} onClose={() => setShowAddEmp(false)} />
      )}
      {scheduleModal && propertyId && (
        <ScheduleModal
          employee={scheduleModal.employee}
          date={scheduleModal.date}
          existing={scheduleModal.existing}
          propertyId={propertyId}
          onClose={() => setScheduleModal(null)}
          standardMinutes={rules.standardShiftMinutes}
          defaultStart={rules.startTime ?? '09:00'}
          defaultEnd={rules.endTime ?? '17:30'}
          lunchMinutes={rules.lunchMinutes ?? 30}
          weeklyLimit={rules.weeklyLimitMinutes}
          otherWeekMinutes={Math.max(0, (weekByEmployee[scheduleModal.employee.id]?.workedMinutes ?? 0) - (scheduleModal.existing?.hours?.workedMinutes ?? 0))}
        />
      )}

      {rulesOpen && propertyId && <ShiftRulesModal propertyId={propertyId} rules={rules} onClose={() => setRulesOpen(false)} />}
      {copyOpen && propertyId && (
        <CopyScheduleModal propertyId={propertyId} weekStart={weekStart} weekEnd={weekEnd} department={schedDept} onClose={() => setCopyOpen(false)} />
      )}

      {loginEmp && propertyId && (
        <LoginModal employee={loginEmp} propertyId={propertyId} onClose={() => setLoginEmp(null)} />
      )}

      {editEmp && (
        <EditRoleModal
          employee={editEmp}
          onClose={() => setEditEmp(null)}
          onSave={async (jobRole: string) => {
            try {
              await api.patch(`/properties/${propertyId}/employees/${editEmp.id}`, { jobRole });
              qc.invalidateQueries({ queryKey: ['employees', propertyId] });
              toast.success('Role updated');
              setEditEmp(null);
            } catch {
              toast.error('Failed to update role');
            }
          }}
        />
      )}
    </div>
  );
}

function EditRoleModal({ employee, onClose, onSave }: { employee: any; onClose: () => void; onSave: (r: string) => void }) {
  const [jobRole, setJobRole] = useState(employee.jobRole ?? '');
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-xl w-full max-w-xs p-5 space-y-4" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-slate-900">Edit Role</h2>
          <button onClick={onClose}><X className="w-4 h-4 text-slate-400" /></button>
        </div>
        <p className="text-sm text-slate-600">{employee.firstName} {employee.lastName}</p>
        <div>
          <label className="text-xs font-medium text-slate-600 mb-1 block">Job Role</label>
          <input
            type="text"
            value={jobRole}
            onChange={e => setJobRole(e.target.value)}
            placeholder="e.g. Laundry Attendant"
            className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
          />
          <p className="text-xs text-slate-400 mt-1">Tip: Use "Laundry Attendant" to exclude from room assignments</p>
        </div>
        <button onClick={() => onSave(jobRole)} className="w-full py-2 bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium rounded-lg transition">Save</button>
      </div>
    </div>
  );
}
