'use client';
import { useState, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from '@/store/auth';
import { api, errorMessage } from '@/lib/api';
import { LIVE_QUERY } from '@/lib/live';
import { TASK_TYPE_LABELS, formatTime, cn } from '@/lib/utils';
import { DEFAULT_TYPE_STYLE, TASK_TYPE_STYLE } from '@/components/staff/ui';
import { ErrorBox } from '@/components/ui/states';
import { toast } from 'sonner';
import { ServicePicker, serviceLabel, serviceReady } from '@/components/staff/ServicePicker';
import { Clock, User, AlertCircle, Play, CheckCircle, Plus, X, Sparkles, SkipForward, ArrowUpDown, ChevronDown, ChevronUp, Users, XCircle, MoreHorizontal, Trash2, CheckSquare, Repeat } from 'lucide-react';
import { ConfirmDelete } from '@/components/ui/ConfirmDelete';
import { ShiftCapacity } from '@/components/tasks/ShiftCapacity';

const TASK_COLUMNS = [
  { key: 'PENDING', label: 'Pending' },
  { key: 'ASSIGNED', label: 'Assigned' },
  { key: 'IN_PROGRESS', label: 'In Progress' },
  { key: 'COMPLETED', label: 'Completed' },
];

const TASK_TYPES = [
  'CLEANING_CHECKOUT', 'CLEANING_STAYOVER', 'CLEANING_DEEP', 'CLEANING_LIGHT',
  'CLEANING_SPECIAL', 'CLEANING_PUBLIC_AREA', 'INSPECTION', 'MAINTENANCE',
  'SUPPLY_DELIVERY', 'OTHER',
];

type Load = { rooms: number; areas: number; minutes: number };
const CLEANING = ['CLEANING_CHECKOUT', 'CLEANING_STAYOVER', 'CLEANING_DEEP', 'CLEANING_LIGHT', 'CLEANING_PUBLIC_AREA'];

function loadsOf(tasks: any[]) {
  const loads = new Map<string, Load>();
  for (const t of tasks) {
    const id = t.assignedEmployee?.id;
    if (!id || t.status === 'CANCELLED' || !CLEANING.includes(t.type)) continue;
    const l = loads.get(id) ?? { rooms: 0, areas: 0, minutes: 0 };
    if (t.type === 'CLEANING_PUBLIC_AREA') l.areas++; else l.rooms++;
    l.minutes += t.estimatedMinutes ?? 0;
    loads.set(id, l);
  }
  return loads;
}

function loadText(l?: Load) {
  if (!l) return 'Nothing assigned today';
  const time = `${Math.floor(l.minutes / 60)}h ${l.minutes % 60}m`;
  const count = (n: number, one: string) => (n ? `${n} ${one}${n === 1 ? '' : 's'}` : null);
  return [time, count(l.rooms, 'room'), count(l.areas, 'public area')].filter(Boolean).join(' · ');
}

function AssignModal({ task, employees, loads, propertyId, onClose }: {
  task: any; employees: any[]; loads: Map<string, Load>; propertyId: string; onClose: () => void;
}) {
  const qc = useQueryClient();
  const mut = useMutation({
    mutationFn: (employeeId: string) =>
      api.patch(`/properties/${propertyId}/tasks/${task.id}/assign`, { employeeId }).then(r => r.data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tasks', propertyId] });
      qc.invalidateQueries({ queryKey: ['floor-view', propertyId] });
      qc.invalidateQueries({ queryKey: ['employee-workload', propertyId] });
      toast.success(task.assignedEmployee ? 'Task reassigned' : 'Task assigned');
      onClose();
    },
    onError: (err: any) => toast.error(err?.response?.data?.message ?? 'Failed to assign'),
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-xl w-full max-w-sm p-5" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-semibold text-slate-900">{task.assignedEmployee ? 'Reassign Task' : 'Assign Task'}</h2>
          <button onClick={onClose}><X className="w-4 h-4 text-slate-400" /></button>
        </div>
        <p className="text-sm text-slate-600 mb-3">{TASK_TYPE_LABELS[task.type] || task.type} {task.room ? `— Rm ${task.room.number}` : ''}</p>
        <div className="space-y-1.5 max-h-72 overflow-y-auto">
          {employees.map(emp => (
            <button
              key={emp.id}
              onClick={() => mut.mutate(emp.id)}
              disabled={mut.isPending || emp.id === task.assignedEmployee?.id}
              className="w-full text-left px-3 py-2.5 rounded-lg hover:bg-brand-50 border border-slate-100 hover:border-brand-200 transition flex items-center gap-3"
            >
              <div className="w-7 h-7 rounded-full bg-brand-100 text-brand-700 flex items-center justify-center text-xs font-semibold flex-shrink-0">
                {emp.firstName[0]}{emp.lastName[0]}
              </div>
              <div>
                <div className="text-sm font-medium text-slate-800">{emp.firstName} {emp.lastName}</div>
                <div className="text-xs text-slate-400">{emp.id === task.assignedEmployee?.id ? 'Currently assigned' : emp.jobRole}</div>
                {emp.department === 'HOUSEKEEPING' && <div className="text-xs text-slate-500">{loadText(loads.get(emp.id))}</div>}
              </div>
            </button>
          ))}
          {employees.length === 0 && <p className="text-sm text-slate-400 text-center py-4">No employees found</p>}
        </div>
      </div>
    </div>
  );
}

function CreateTaskModal({ propertyId, rooms, areas, employees, loads, onClose }: {
  propertyId: string; rooms: any[]; areas: any[]; employees: any[]; loads: Map<string, Load>; onClose: () => void;
}) {
  const qc = useQueryClient();
  const [form, setForm] = useState({
    type: 'CLEANING_STAYOVER',
    title: '',
    priority: 'NORMAL',
    roomId: '',
    areaId: '',
    assignedEmployeeId: '',
    estimatedMinutes: '',
    description: '',
  });

  const isArea = form.type === 'CLEANING_PUBLIC_AREA';
  const chosenArea = areas.find(a => a.id === form.areaId);

  const mut = useMutation({
    mutationFn: () => api.post(`/properties/${propertyId}/tasks`, {
      type: form.type,
      title: form.title || (isArea && chosenArea ? `Clean ${chosenArea.name}` : (TASK_TYPE_LABELS[form.type] ?? form.type)),
      priority: form.priority,
      roomId: isArea ? undefined : (form.roomId || undefined),
      areaId: isArea ? form.areaId : undefined,
      assignedEmployeeId: form.assignedEmployeeId || undefined,
      estimatedMinutes: isArea ? chosenArea?.estimatedMinutes : form.estimatedMinutes ? parseInt(form.estimatedMinutes) : undefined,
      description: form.description || undefined,
    }).then(r => r.data),
    onSuccess: (data: any) => {
      qc.invalidateQueries({ queryKey: ['tasks', propertyId] });
      qc.invalidateQueries({ queryKey: ['task-duplicates', propertyId] });
      toast.success(data?.merged ? 'That job was already on the board, so your note was added to it' : 'Task created');
      onClose();
    },
    onError: (err: any) => toast.error(err?.response?.data?.message ?? 'Failed to create task'),
  });

  const set = (k: string, v: string) => setForm(f => ({ ...f, [k]: v }));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-xl w-full max-w-md p-5 space-y-4" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-slate-900">Create Task</h2>
          <button onClick={onClose}><X className="w-4 h-4 text-slate-400" /></button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2">
            <label className="text-xs font-medium text-slate-600 mb-1 block">Task Type</label>
            <select value={form.type} onChange={e => set('type', e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-500">
              {TASK_TYPES.map(t => <option key={t} value={t}>{TASK_TYPE_LABELS[t] ?? t}</option>)}
            </select>
          </div>

          <div>
            <label className="text-xs font-medium text-slate-600 mb-1 block">Priority</label>
            <select value={form.priority} onChange={e => set('priority', e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-500">
              {['URGENT', 'HIGH', 'NORMAL', 'LOW'].map(p => <option key={p} value={p}>{p}</option>)}
            </select>
          </div>

          {!isArea && (
          <div>
            <label className="text-xs font-medium text-slate-600 mb-1 block">Est. Minutes</label>
            <input type="number" min="1" placeholder="30" value={form.estimatedMinutes}
              onChange={e => set('estimatedMinutes', e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-500" />
          </div>
          )}

          {isArea ? (
            <div className="col-span-2">
              <label className="text-xs font-medium text-slate-600 mb-1 block">Which area? *</label>
              <select value={form.areaId} onChange={e => set('areaId', e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-500">
                <option value="">— Choose an area —</option>
                {areas.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
              {areas.length === 0 && <p className="mt-1 text-xs text-amber-700">No public areas yet. Add them on the Public Areas page first.</p>}
            </div>
          ) : (
          <div className="col-span-2">
            <label className="text-xs font-medium text-slate-600 mb-1 block">Room (optional)</label>
            <select value={form.roomId} onChange={e => set('roomId', e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-500">
              <option value="">— No room —</option>
              {rooms.map(r => (
                <option key={r.id} value={r.id}>Rm {r.number}{r.floor ? ` (Floor ${r.floor.number})` : ''}</option>
              ))}
            </select>
          </div>
          )}

          <div className="col-span-2">
            <label className="text-xs font-medium text-slate-600 mb-1 block">Assign To (optional)</label>
            <select value={form.assignedEmployeeId} onChange={e => set('assignedEmployeeId', e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-500">
              <option value="">— Unassigned —</option>
              {employees.map(emp => (
                <option key={emp.id} value={emp.id}>{emp.firstName} {emp.lastName}{emp.department === 'HOUSEKEEPING' ? ` (${loadText(loads.get(emp.id))})` : ''}</option>
              ))}
            </select>
          </div>

          <div className="col-span-2">
            <label className="text-xs font-medium text-slate-600 mb-1 block">Notes (optional)</label>
            <textarea rows={2} placeholder="Any special instructions…" value={form.description}
              onChange={e => set('description', e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 resize-none" />
          </div>
        </div>

        <button
          onClick={() => mut.mutate()}
          disabled={mut.isPending || (isArea && !form.areaId)}
          className="w-full py-2 bg-brand-600 hover:bg-brand-700 text-white text-sm font-medium rounded-lg transition disabled:opacity-50"
        >
          {mut.isPending ? 'Creating…' : 'Create Task'}
        </button>
      </div>
    </div>
  );
}

// The numbers check-out priorities come from, so the manager can see why a room is or is not urgent.
function DayOutlook({ propertyId }: { propertyId: string }) {
  const { data: d } = useQuery({
    queryKey: ['tasks', propertyId, 'day-outlook'],
    queryFn: () => api.get(`/properties/${propertyId}/tasks/day-outlook`).then(r => r.data),
    enabled: !!propertyId,
    ...LIVE_QUERY,
  });
  if (!d) return null;
  const item = (n: number, text: string) => (
    <div className="bg-white px-4 py-2.5"><div className="num text-2xl font-semibold leading-none">{n}</div><div className="mt-1 text-xs font-medium text-slate-500">{text}</div></div>
  );
  return (
    <section className="card overflow-hidden" aria-label="Today at a glance">
      <div className="grid grid-cols-2 gap-px bg-line sm:grid-cols-4">
        {item(d.arrivalsToCome, `Arrival${d.arrivalsToCome === 1 ? '' : 's'} still to come`)}
        {item(d.readyRooms, `Spare ready room${d.readyRooms === 1 ? '' : 's'}`)}
        {item(d.checkoutsLeft, `Check-out clean${d.checkoutsLeft === 1 ? '' : 's'} left`)}
        {item(d.stayoversLeft, `Stayover${d.stayoversLeft === 1 ? '' : 's'} left`)}
      </div>
      <p className="border-t border-line px-4 py-2 text-xs text-slate-500">Stayovers come first until check-out time. A check-out is high priority only when an arriving guest is booked into it or no ready room of its type is left.</p>
    </section>
  );
}

// A job that is finished is the record that it was done, so it stays.
const canDelete = (task: any) => ['PENDING', 'ASSIGNED', 'IN_PROGRESS', 'PAUSED'].includes(task.status);
const jobName = (task: any) => task.room ? `Room ${task.room.number} · ${TASK_TYPE_LABELS[task.type] || task.type}` : task.area?.name ?? TASK_TYPE_LABELS[task.type] ?? task.type;

function TaskCard({ task, onStart, onComplete, onAssign, onSkip, onOpen, selecting, picked, onPick }: {
  task: any; onStart: () => void; onComplete: () => void; onAssign: () => void; onSkip: () => void;
  onOpen: () => void; selecting: boolean; picked: boolean; onPick: () => void;
}) {
  const type = TASK_TYPE_STYLE[task.type] ?? DEFAULT_TYPE_STYLE;
  const hot = ['URGENT', 'HIGH'].includes(task.priority) && task.status !== 'COMPLETED';

  return (
    <div
      onClick={selecting ? (canDelete(task) ? onPick : undefined) : onOpen}
      className={cn('space-y-2 rounded-lg border border-l-[3px] bg-white p-3 transition-colors', type.stripe, picked ? 'border-brand-500 ring-2 ring-brand-200' : 'border-line',
        selecting && !canDelete(task) ? 'opacity-50' : 'cursor-pointer hover:bg-slate-50')}
    >
      <div className="flex items-start gap-2">
        {selecting && (
          <input type="checkbox" className="mt-1 h-4 w-4 flex-shrink-0" checked={picked} disabled={!canDelete(task)} onChange={onPick} onClick={e => e.stopPropagation()}
            aria-label={`Select ${jobName(task)}`} title={canDelete(task) ? undefined : 'Finished jobs are kept as cleaning records'} />
        )}
        <div className="min-w-0 flex-1">
          <div className={cn('leading-tight', task.room ? 'num text-xl font-semibold' : 'text-sm font-bold')}>{task.room ? task.room.number : task.area?.name ?? task.title}</div>
          <span className={cn('mt-1 inline-block rounded px-1.5 py-px text-[11px] font-semibold', type.chip)}>{TASK_TYPE_LABELS[task.type] || task.type}</span>
        </div>
        {hot && <span className={cn('rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide', task.priority === 'URGENT' ? 'bg-red-600 text-white' : 'bg-orange-100 text-orange-800')}>{task.priority}</span>}
      </div>

      {task.description?.trim() && task.status !== 'COMPLETED' && (
        <p className="text-xs text-amber-800 bg-amber-50 rounded px-2 py-1 line-clamp-2" title={task.description}>{task.description}</p>
      )}

      {task.status !== 'COMPLETED' && task.priorityReason && (
        <p className="text-xs font-medium text-slate-600">{task.priorityReason}</p>
      )}

      {task.status === 'ASSIGNED' && task.history?.[0]?.notes && (
        <p className="text-xs text-rose-800 bg-rose-50 rounded px-2 py-1" title={task.history[0].notes}>{task.history[0].notes}</p>
      )}

      {task.status === 'COMPLETED' && serviceLabel(task.serviceProvided) && (
        <div className="text-xs font-medium text-slate-600">Service: {serviceLabel(task.serviceProvided)}{task.serviceProvided === 'OTHER' && task.notes ? ` - ${task.notes}` : ''}</div>
      )}

      {task.assignedEmployee && (
        <div className="flex items-center gap-1.5 text-xs text-slate-500">
          <User className="w-3 h-3" />
          <span className="truncate font-medium text-slate-700">{task.assignedEmployee.firstName} {task.assignedEmployee.lastName}</span>
        </div>
      )}

      <div className="flex items-center justify-between">
        {!!task.estimatedMinutes && task.type !== 'CLEANING_PUBLIC_AREA' && (
          <div className="flex items-center gap-1 text-xs text-slate-400">
            <Clock className="w-3 h-3" />
            <span className="num">{task.estimatedMinutes} min</span>
          </div>
        )}
        {task.dueBy && (
          <div className="flex items-center gap-1 text-xs text-amber-600">
            <AlertCircle className="w-3 h-3" />
            Due {formatTime(task.dueBy)}
          </div>
        )}
      </div>

      {!selecting && <div className="flex gap-2 pt-1 flex-wrap items-center" onClick={e => e.stopPropagation()}>
        {task.status === 'PENDING' && (
          <button onClick={onAssign}
            className="flex items-center gap-1.5 px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium rounded transition">
            <User className="w-3 h-3" /> Assign
          </button>
        )}
        {task.status === 'ASSIGNED' && (
          <button onClick={onAssign}
            title="Give this room to a different housekeeper"
            className="flex items-center gap-1.5 px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium rounded transition">
            <User className="w-3 h-3" /> Reassign
          </button>
        )}
        {task.status === 'ASSIGNED' && (
          <button onClick={onStart}
            className="flex items-center gap-1.5 px-2 py-1 bg-brand-50 hover:bg-brand-100 text-brand-700 text-xs font-medium rounded transition">
            <Play className="w-3 h-3" /> Start
          </button>
        )}
        {task.status === 'IN_PROGRESS' && (
          <button onClick={onComplete}
            className="flex items-center gap-1.5 px-2 py-1 bg-green-50 hover:bg-green-100 text-green-700 text-xs font-medium rounded transition">
            <CheckCircle className="w-3 h-3" /> Complete
          </button>
        )}
        {['PENDING', 'ASSIGNED'].includes(task.status) && (
          <button onClick={onSkip}
            title="Mark as not completed today - saves to history"
            className="flex items-center gap-1.5 px-2 py-1 bg-red-50 hover:bg-red-100 text-red-600 text-xs font-medium rounded transition">
            <SkipForward className="w-3 h-3" /> Skip
          </button>
        )}
        <button onClick={onOpen} aria-label={`Options for ${jobName(task)}`} className="ml-auto rounded px-1.5 py-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
          <MoreHorizontal className="w-4 h-4" />
        </button>
      </div>}
    </div>
  );
}

function CompleteStayoverModal({ task, busy, onClose, onSubmit }: { task: any; busy: boolean; onClose: () => void; onSubmit: (service: string, notes: string) => void }) {
  const [service, setService] = useState('');
  const [notes, setNotes] = useState('');
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="w-full max-w-sm space-y-4 rounded-xl bg-white p-5 shadow-xl" onClick={e => e.stopPropagation()}>
        <h2 className="font-semibold text-slate-900">Complete room {task.room?.number}</h2>
        <ServicePicker value={service} onChange={setService} notes={notes} onNotes={setNotes} />
        <div className="flex gap-2">
          <button onClick={onClose} className="flex-1 rounded-lg border border-slate-200 py-2 text-sm text-slate-600">Cancel</button>
          <button disabled={busy || !serviceReady(true, service, notes)} onClick={() => onSubmit(service, notes)} className="flex-1 rounded-lg bg-green-600 py-2 text-sm font-medium text-white disabled:opacity-50">{busy ? 'Saving…' : 'Complete'}</button>
        </div>
      </div>
    </div>
  );
}

export default function TasksPage() {
  const user = useAuthStore(s => s.user);
  const propertyId = user?.propertyId;
  const qc = useQueryClient();
  const _now = new Date();
  const today = `${_now.getFullYear()}-${String(_now.getMonth() + 1).padStart(2, '0')}-${String(_now.getDate()).padStart(2, '0')}`;

  const [createOpen, setCreateOpen] = useState(false);
  const [assignTask, setAssignTask] = useState<any>(null);
  const [completing, setCompleting] = useState<any>(null);
  const [openTaskId, setOpenTaskId] = useState<string | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [deleting, setDeleting] = useState<any[] | null>(null);
  const [sortBy, setSortBy] = useState<'room' | 'employee' | 'priority' | 'default'>('default');
  const [hkExpanded, setHkExpanded] = useState(true);
  const [selectedHk, setSelectedHk] = useState<string | null>(null);

  const generateMutation = useMutation({
    mutationFn: (autoAssign: boolean) =>
      api.post(`/properties/${propertyId}/tasks/generate-daily?autoAssign=${autoAssign}&date=${today}`).then(r => r.data),
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: ['tasks', propertyId] });
      qc.refetchQueries({ queryKey: ['tasks', propertyId] });
      qc.invalidateQueries({ queryKey: ['shift-capacity', propertyId] });
      const msg = `${data.generated} tasks created: ${data.checkout} checkouts, ${data.stayover} stayovers${data.autoAssigned ? ` → assigned to ${data.housekeepers} housekeepers` : ''}${data.skippedDoNotDisturb ? ` · ${data.skippedDoNotDisturb} Do Not Disturb room(s) skipped` : ''}${data.roomStatusesFixed ? ` · ${data.roomStatusesFixed} room status(es) corrected to match reservations` : ''}${data.withdrawnCheckouts ? ` · ${data.withdrawnCheckouts} check-out task(s) withdrawn because the guest stays longer (see room history)` : ''}`;
      toast.success(msg);
      const cap = data.capacity;
      if (cap?.deferredStayovers?.length) {
        toast.info(`${cap.deferredStayovers.length} stayover${cap.deferredStayovers.length === 1 ? '' : 's'} (room${cap.deferredStayovers.length === 1 ? '' : 's'} ${cap.deferredStayovers.join(', ')}) held until tomorrow so every check-out fits. Nobody is owed a service they will miss.`);
      }
      if (cap?.overtimeMinutes > 0) {
        toast.warning(`Even with those held back, today is ${cap.overtimeMinutes} min over what the housekeepers on shift can do${cap.overtimeHousekeepers?.length ? ` (${cap.overtimeHousekeepers.join(', ')})` : ''}. All check-outs stay assigned: plan overtime or extra help.`);
      }
      const w = data.workload;
      if (w && (w.status === 'OVERTIME' || w.status === 'NO_STAFF')) {
        toast.warning(w.status === 'NO_STAFF'
          ? `No housekeepers are scheduled today for ${w.totalHours} h of cleaning.`
          : `Today averages ${w.avgHoursPerHousekeeper} h per housekeeper - add ${w.extraHousekeepersNeeded} more to stay inside the shift.`);
      }
    },
    onError: (err: any) => toast.error(err?.response?.data?.message ?? 'Failed to generate tasks'),
  });

  const clearMutation = useMutation({
    mutationFn: () =>
      api.post(`/properties/${propertyId}/tasks/clear-daily?date=${today}`).then(r => r.data),
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: ['tasks', propertyId] });
      qc.invalidateQueries({ queryKey: ['floor-view', propertyId] });
      qc.invalidateQueries({ queryKey: ['employee-workload', propertyId] });
      toast.success(`${data.cancelled} unstarted tasks cancelled`);
    },
    onError: (err: any) => toast.error(err?.response?.data?.message ?? 'Failed to clear tasks'),
  });

  const rebalanceMutation = useMutation({
    mutationFn: () =>
      api.post(`/properties/${propertyId}/tasks/rebalance-daily?date=${today}`).then(r => r.data),
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: ['tasks', propertyId] });
      qc.invalidateQueries({ queryKey: ['floor-view', propertyId] });
      qc.invalidateQueries({ queryKey: ['employee-workload', propertyId] });
      qc.invalidateQueries({ queryKey: ['shift-capacity', propertyId] });
      toast.success(data.moved > 0
        ? `${data.moved} room${data.moved === 1 ? '' : 's'} re-sorted so each housekeeper has one block of rooms`
        : 'Rooms are already in order');
      if (data.overLimit?.length) toast.warning(`${data.overLimit.join(', ')} still ${data.overLimit.length === 1 ? 'has' : 'have'} more than a shift of work. Nobody has time to take it, so it is overtime or needs extra help.`);
    },
    onError: (err: any) => toast.error(err?.response?.data?.message ?? 'Failed to re-sort rooms'),
  });

  const { data: tasks = [], isLoading, isError, refetch } = useQuery({
    queryKey: ['tasks', propertyId, today],
    queryFn: () => api.get(`/properties/${propertyId}/tasks?date=${today}`).then(r => r.data),
    enabled: !!propertyId,
    staleTime: 0,
    refetchInterval: 30_000,
  });

  const unstartedCount = tasks.filter((t: any) => ['PENDING', 'ASSIGNED'].includes(t.status) && ['CLEANING_CHECKOUT','CLEANING_STAYOVER','CLEANING_DEEP','CLEANING_LIGHT'].includes(t.type)).length;

  const { data: employees = [] } = useQuery({
    queryKey: ['employees', propertyId],
    queryFn: () => api.get(`/properties/${propertyId}/employees`).then(r => r.data),
    enabled: !!propertyId,
  });

  const { data: rooms = [] } = useQuery({
    queryKey: ['rooms', propertyId],
    queryFn: () => api.get(`/properties/${propertyId}/rooms`).then(r => r.data),
    enabled: !!propertyId,
  });

  const { data: areas = [] } = useQuery({
    queryKey: ['areas', propertyId],
    queryFn: () => api.get(`/properties/${propertyId}/areas`).then(r => r.data),
    enabled: !!propertyId,
  });

  const skipMutation = useMutation({
    mutationFn: (taskId: string) => api.patch(`/properties/${propertyId}/tasks/${taskId}/skip`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tasks', propertyId] });
      qc.refetchQueries({ queryKey: ['tasks', propertyId] });
      toast.success('Task marked as not completed - saved to room history');
    },
    onError: (err: any) => toast.error(err?.response?.data?.message ?? 'Could not skip task'),
  });

  const startMutation = useMutation({
    mutationFn: (taskId: string) => api.patch(`/properties/${propertyId}/tasks/${taskId}/start`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['tasks', propertyId] }); toast.success('Task started'); },
    onError: (err: any) => toast.error(err?.response?.data?.message ?? 'Could not start task'),
  });

  const completeMutation = useMutation({
    mutationFn: (v: { taskId: string; serviceProvided?: string; notes?: string }) =>
      api.patch(`/properties/${propertyId}/tasks/${v.taskId}/complete`, { serviceProvided: v.serviceProvided, notes: v.notes || undefined }),
    onSuccess: () => {
      setCompleting(null);
      qc.invalidateQueries({ queryKey: ['tasks', propertyId] });
      qc.refetchQueries({ queryKey: ['tasks', propertyId] });
      toast.success('Task completed');
    },
    onError: (err: any) => toast.error(err?.response?.data?.message ?? 'Could not complete task'),
  });

  const deleteMutation = useMutation({
    mutationFn: (ids: string[]) => api.post(`/properties/${propertyId}/tasks/delete-many`, { ids }).then(r => r.data),
    onSuccess: (res: { deleted: number; kept: number }) => {
      setDeleting(null); setOpenTaskId(null); setSelected([]); setSelecting(false);
      toast.success(`${res.deleted} task${res.deleted === 1 ? '' : 's'} deleted${res.kept ? ` · ${res.kept} kept because ${res.kept === 1 ? 'it was' : 'they were'} already finished` : ''}`);
      for (const key of ['tasks', 'task-duplicates', 'dashboard-summary', 'notifications']) qc.invalidateQueries({ queryKey: [key] });
    },
    onError: e => toast.error(errorMessage(e, 'Could not delete.')),
  });

  const PRIORITY_ORDER: Record<string, number> = { URGENT: 0, HIGH: 1, NORMAL: 2, LOW: 3 };

  const sortTasks = (arr: any[]) => {
    if (sortBy === 'room') {
      return [...arr].sort((a, b) => {
        const na = parseInt(a.room?.number?.replace(/\D/g, '') || '99999');
        const nb = parseInt(b.room?.number?.replace(/\D/g, '') || '99999');
        return na - nb;
      });
    }
    if (sortBy === 'employee') {
      return [...arr].sort((a, b) => {
        const ea = a.assignedEmployee ? `${a.assignedEmployee.lastName} ${a.assignedEmployee.firstName}` : 'zzz';
        const eb = b.assignedEmployee ? `${b.assignedEmployee.lastName} ${b.assignedEmployee.firstName}` : 'zzz';
        return ea.localeCompare(eb);
      });
    }
    if (sortBy === 'priority') {
      return [...arr].sort((a, b) => (PRIORITY_ORDER[a.priority] ?? 9) - (PRIORITY_ORDER[b.priority] ?? 9));
    }
    return arr;
  };

  const grouped = TASK_COLUMNS.reduce((acc, col) => {
    const colTasks = tasks.filter((t: any) => t.status === col.key);
    if (col.key === 'ASSIGNED') {
      return {
        ...acc,
        [col.key]: [...colTasks].sort((a, b) => {
          const ea = a.assignedEmployee ? `${a.assignedEmployee.lastName} ${a.assignedEmployee.firstName}` : 'zzz';
          const eb = b.assignedEmployee ? `${b.assignedEmployee.lastName} ${b.assignedEmployee.firstName}` : 'zzz';
          if (ea !== eb) return ea.localeCompare(eb);
          return (parseInt(a.room?.number?.replace(/\D/g,'') || '0')) - (parseInt(b.room?.number?.replace(/\D/g,'') || '0'));
        }),
      };
    }
    return { ...acc, [col.key]: sortTasks(colTasks) };
  }, {} as Record<string, any[]>);

  // Per-housekeeper stats - only non-cancelled cleaning tasks, public areas included
  const hkSummary = useMemo(() => {
    const map = new Map<string, { emp: any; checkouts: number; stayovers: number; areas: number; total: number; estMin: number; done: number }>();
    tasks
      .filter((t: any) => t.status !== 'CANCELLED' && ['CLEANING_CHECKOUT','CLEANING_STAYOVER','CLEANING_PUBLIC_AREA'].includes(t.type))
      .forEach((t: any) => {
        if (!t.assignedEmployee) return;
        const emp = t.assignedEmployee;
        if (!map.has(emp.id)) map.set(emp.id, { emp, checkouts: 0, stayovers: 0, areas: 0, total: 0, estMin: 0, done: 0 });
        const s = map.get(emp.id)!;
        s.total++;
        s.estMin += t.estimatedMinutes ?? 0;
        if (t.status === 'COMPLETED') s.done++;
        if (t.type === 'CLEANING_CHECKOUT') s.checkouts++;
        if (t.type === 'CLEANING_STAYOVER') s.stayovers++;
        if (t.type === 'CLEANING_PUBLIC_AREA') s.areas++;
      });
    return Array.from(map.values()).sort((a, b) => a.emp.lastName.localeCompare(b.emp.lastName));
  }, [tasks]);

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="h-8 bg-slate-200 rounded w-48 animate-pulse" />
        <div className="grid grid-cols-4 gap-4">
          {[...Array(4)].map((_, i) => <div key={i} className="h-96 bg-slate-100 rounded-xl animate-pulse" />)}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="whitespace-nowrap text-2xl font-bold">Tasks</h1>
          <p className="text-slate-500 text-sm mt-0.5">{tasks.filter((t: any) => t.status !== 'CANCELLED').length} tasks today</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => { setSelecting(v => !v); setSelected([]); }}
            aria-pressed={selecting}
            className={cn('btn', selecting ? 'bg-slate-900 text-white' : 'btn-quiet')}
          >
            <CheckSquare className="w-4 h-4" /> {selecting ? 'Done selecting' : 'Select'}
          </button>
          <button
            onClick={() => {
              if (window.confirm(`Cancel ${unstartedCount} unstarted cleaning tasks for today? Completed and in-progress tasks are kept. Cancelled tasks are recorded in room history.`)) clearMutation.mutate();
            }}
            disabled={clearMutation.isPending || unstartedCount === 0}
            title="Cancel all pending/assigned cleaning tasks for today so you can regenerate"
            className={'btn btn-danger'}
          >
            <XCircle className="w-4 h-4" />
            {clearMutation.isPending ? 'Clearing…' : `Clear unstarted${unstartedCount ? ` (${unstartedCount})` : ''}`}
          </button>
          <button
            onClick={() => rebalanceMutation.mutate()}
            disabled={rebalanceMutation.isPending || unstartedCount === 0}
            title="Re-sort unstarted rooms so each housekeeper has one block of rooms. Rooms you assigned by hand stay put."
            className={'btn btn-secondary'}
          >
            <ArrowUpDown className="w-4 h-4" />
            {rebalanceMutation.isPending ? 'Sorting…' : 'Balance rooms'}
          </button>
          <button
            onClick={() => generateMutation.mutate(true)}
            disabled={generateMutation.isPending}
            title="Create tasks for all checkout and stayover rooms, auto-assign to on-shift housekeepers"
            className={'btn btn-secondary'}
          >
            <Sparkles className="w-4 h-4" />
            {generateMutation.isPending ? 'Generating…' : 'Create today’s jobs'}
          </button>
          <button
            onClick={() => setCreateOpen(true)}
            className={'btn btn-primary'}
          >
            <Plus className="w-4 h-4" /> New task
          </button>
        </div>
      </div>

      {isError && <ErrorBox message="Today’s jobs could not load. The list below may be out of date." onRetry={() => refetch()} />}

      <DuplicatesBanner propertyId={propertyId!} />

      <DayOutlook propertyId={propertyId!} />

      <ShiftCapacity propertyId={propertyId!} date={today} />

      <div className="flex items-center gap-2 flex-wrap">
        <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
        <span className="text-xs text-slate-500 font-medium">Sort by:</span>
        {(['default', 'room', 'employee', 'priority'] as const).map(opt => (
          <button
            key={opt}
            onClick={() => setSortBy(opt)}
            className={cn(
              'px-3 py-1 rounded-full text-xs font-medium transition',
              sortBy === opt ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            )}
          >
            {opt === 'default' ? 'Default' : opt === 'room' ? 'Room Number' : opt === 'employee' ? 'Employee' : 'Priority'}
          </button>
        ))}
      </div>

      {hkSummary.length > 0 && (
        <div className="bg-white rounded-xl border border-slate-100 shadow-sm">
          <button
            onClick={() => setHkExpanded(e => !e)}
            className="w-full flex items-center justify-between px-4 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 rounded-xl transition"
          >
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-brand-600" />
              Housekeepers Today
              <span className="text-xs font-normal text-slate-400">{hkSummary.length} on shift</span>
            </div>
            {hkExpanded ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
          </button>
          {hkExpanded && (
            <div className="px-4 pb-4 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
              {hkSummary.map(({ emp, checkouts, stayovers, areas, total, estMin, done }) => {
                const pct = total > 0 ? Math.round((done / total) * 100) : 0;
                const isSelected = selectedHk === emp.id;
                const hkTasks = tasks.filter((t: any) => t.assignedEmployee?.id === emp.id && t.status !== 'CANCELLED' && ['CLEANING_CHECKOUT','CLEANING_STAYOVER','CLEANING_PUBLIC_AREA'].includes(t.type));
                return (
                  <div key={emp.id}
                    onClick={() => setSelectedHk(isSelected ? null : emp.id)}
                    className={cn('rounded-lg border p-3 cursor-pointer transition', isSelected ? 'border-brand-400 bg-brand-50' : 'border-slate-100 hover:border-slate-200 hover:bg-slate-50')}
                  >
                    <div className="flex items-center gap-2 mb-2">
                      <div className="w-7 h-7 rounded-full bg-brand-100 text-brand-700 flex items-center justify-center text-xs font-bold flex-shrink-0">
                        {emp.firstName[0]}{emp.lastName[0]}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-800 truncate">{emp.firstName} {emp.lastName}</div>
                        <div className="text-[10px] text-slate-400">{done}/{total} done · ~{Math.round(estMin/60*10)/10}h</div>
                      </div>
                    </div>
                    <div className="flex gap-3 text-xs mb-2">
                      <span className="text-amber-700 font-semibold">{checkouts} CO</span>
                      <span className="text-blue-600 font-semibold">{stayovers} SO</span>
                      {areas > 0 && <span className="text-teal-700 font-semibold">{areas} public</span>}
                    </div>
                    <div className="w-full bg-slate-100 rounded-full h-1">
                      <div className="bg-green-500 h-1 rounded-full transition-all" style={{ width: `${pct}%` }} />
                    </div>
                    {isSelected && hkTasks.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {hkTasks
                          .sort((a: any, b: any) => (parseInt(a.room?.number?.replace(/\D/g,'') || '0')) - (parseInt(b.room?.number?.replace(/\D/g,'') || '0')))
                          .map((t: any) => (
                            <span key={t.id} className={cn('text-[10px] px-1.5 py-0.5 rounded font-semibold',
                              t.status === 'COMPLETED'
                                ? 'bg-green-100 text-green-700'
                                : t.type === 'CLEANING_CHECKOUT' ? 'bg-amber-100 text-amber-700' : 'bg-blue-100 text-blue-700'
                            )}>
                              {t.room?.number ?? '—'}{t.status === 'COMPLETED' ? ' ✓' : ''}
                            </span>
                          ))
                        }
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {selecting && (() => {
        const onBoard = tasks.filter((t: any) => TASK_COLUMNS.some(c => c.key === t.status) && canDelete(t));
        const picked = onBoard.filter((t: any) => selected.includes(t.id));
        return (
          <div className="sticky top-2 z-30 flex flex-wrap items-center gap-3 rounded-xl border border-brand-200 bg-brand-50 px-4 py-2.5 text-sm shadow-sm">
            <span className="font-medium text-slate-800">{picked.length} selected</span>
            <button onClick={() => setSelected(picked.length === onBoard.length ? [] : onBoard.map((t: any) => t.id))} disabled={!onBoard.length} className="font-medium text-brand-700 hover:underline disabled:opacity-50">
              {picked.length && picked.length === onBoard.length ? 'Clear selection' : `Select all (${onBoard.length})`}
            </button>
            <span className="text-xs text-slate-500">Finished jobs are kept.</span>
            <button onClick={() => setDeleting(picked)} disabled={!picked.length} className="ml-auto flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 font-medium text-white hover:bg-red-700 disabled:opacity-40">
              <Trash2 className="w-4 h-4" /> Delete
            </button>
          </div>
        );
      })()}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {TASK_COLUMNS.map(col => (
          <div key={col.key} className="min-h-64 rounded-xl border border-line bg-slate-100/50 p-2.5">
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm font-semibold text-slate-700">{col.label}</span>
              <span className="text-xs bg-white text-slate-500 px-2 py-0.5 rounded-full border border-slate-200 font-medium">
                {grouped[col.key]?.length ?? 0}
              </span>
            </div>
            <div className="space-y-2.5">
              {grouped[col.key]?.map((task: any, idx: number, arr: any[]) => {
                const prevEmpId = idx > 0 ? arr[idx - 1].assignedEmployee?.id : null;
                const thisEmpId = task.assignedEmployee?.id ?? null;
                const showDivider = col.key === 'ASSIGNED' && idx > 0 && thisEmpId !== prevEmpId;
                return (
                  <div key={task.id}>
                    {showDivider && (
                      <div className="flex items-center gap-2 my-1">
                        <div className="flex-1 h-px bg-slate-300" />
                        <span className="text-[10px] text-slate-400 font-medium shrink-0">
                          {task.assignedEmployee ? `${task.assignedEmployee.firstName} ${task.assignedEmployee.lastName}` : 'Unassigned'}
                        </span>
                        <div className="flex-1 h-px bg-slate-300" />
                      </div>
                    )}
                    <TaskCard
                      task={task}
                      onStart={() => startMutation.mutate(task.id)}
                      onComplete={() => task.type === 'CLEANING_STAYOVER' ? setCompleting(task) : completeMutation.mutate({ taskId: task.id })}
                      onAssign={() => setAssignTask(task)}
                      onSkip={() => skipMutation.mutate(task.id)}
                      onOpen={() => setOpenTaskId(task.id)}
                      selecting={selecting}
                      picked={selected.includes(task.id)}
                      onPick={() => setSelected(ids => ids.includes(task.id) ? ids.filter(x => x !== task.id) : [...ids, task.id])}
                    />
                  </div>
                );
              })}
              {grouped[col.key]?.length === 0 && (
                <div className="rounded-lg border border-dashed border-slate-300 py-6 text-center text-xs text-slate-400">No {col.label.toLowerCase()} jobs</div>
              )}
            </div>
          </div>
        ))}
      </div>

      {createOpen && (
        <CreateTaskModal
          propertyId={propertyId!}
          rooms={rooms}
          areas={areas}
          employees={employees}
          loads={loadsOf(tasks)}
          onClose={() => setCreateOpen(false)}
        />
      )}

      {(() => {
        const open = tasks.find((t: any) => t.id === openTaskId);
        return open && (
          <TaskOptions task={open} propertyId={propertyId!} onClose={() => setOpenTaskId(null)}
            onAssign={() => { setOpenTaskId(null); setAssignTask(open); }}
            onDelete={() => setDeleting([open])} />
        );
      })()}
      {deleting && (
        <ConfirmDelete title={deleting.length === 1 ? 'Delete this task?' : `Delete ${deleting.length} tasks?`} busy={deleteMutation.isPending}
          onCancel={() => setDeleting(null)} onConfirm={() => deleteMutation.mutate(deleting.map(t => t.id))}>
          {deleting.length === 1 && <p className="font-medium text-slate-800">{jobName(deleting[0])}</p>}
          {deleting.some(t => t.status === 'IN_PROGRESS') && (
            <p className="text-amber-700">{deleting.length === 1 ? 'It is being cleaned right now.' : `${deleting.filter(t => t.status === 'IN_PROGRESS').length} being cleaned right now.`} It will disappear from the housekeeper&apos;s phone.</p>
          )}
          <p>This can&apos;t be undone. The Activity Log keeps a note of what was deleted.</p>
        </ConfirmDelete>
      )}

      {completing && (
        <CompleteStayoverModal
          task={completing}
          busy={completeMutation.isPending}
          onClose={() => setCompleting(null)}
          onSubmit={(serviceProvided, notes) => completeMutation.mutate({ taskId: completing.id, serviceProvided, notes })}
        />
      )}
      {assignTask && (
        <AssignModal
          task={assignTask}
          employees={employees}
          loads={loadsOf(tasks)}
          propertyId={propertyId!}
          onClose={() => setAssignTask(null)}
        />
      )}
    </div>
  );
}

function TaskOptions({ task, propertyId, onClose, onAssign, onDelete }: { task: any; propertyId: string; onClose: () => void; onAssign: () => void; onDelete: () => void }) {
  const qc = useQueryClient();
  const [switching, setSwitching] = useState(false);
  const toStayover = task.type === 'CLEANING_CHECKOUT';
  const canSwitch = !!task.room && ['CLEANING_CHECKOUT', 'CLEANING_STAYOVER'].includes(task.type) && ['PENDING', 'ASSIGNED'].includes(task.status) && !task.isLocked;
  const change = useMutation({
    mutationFn: () => api.patch(`/properties/${propertyId}/tasks/${task.id}/type`, { type: toStayover ? 'CLEANING_STAYOVER' : 'CLEANING_CHECKOUT', note: toStayover ? 'Guest is staying longer' : 'Guest is leaving' }).then(r => r.data),
    onSuccess: () => {
      toast.success(`Room ${task.room?.number} is now a ${toStayover ? 'stayover' : 'check-out'} clean.`);
      ['tasks', 'floor-view', 'rooms', 'room-tasks', 'dashboard-summary', 'employee-workload', 'day-outlook'].forEach(k => qc.invalidateQueries({ queryKey: [k] }));
      onClose();
    },
    onError: e => { toast.error(errorMessage(e, 'Could not change the job.')); setSwitching(false); },
  });
  const rows: [string, string][] = [
    ['Status', TASK_COLUMNS.find(c => c.key === task.status)?.label ?? task.status],
    ['Assigned to', task.assignedEmployee ? `${task.assignedEmployee.firstName} ${task.assignedEmployee.lastName}` : 'No one yet'],
    ['Priority', task.priority],
  ];
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={jobName(task)} className="w-full max-w-sm rounded-xl bg-white p-5 shadow-xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <h2 className="font-semibold text-slate-900">{jobName(task)}</h2>
          <button onClick={onClose} aria-label="Close"><X className="h-4 w-4 text-slate-400" /></button>
        </div>
        <dl className="mt-3 space-y-1.5 text-sm">
          {rows.map(([k, v]) => <div key={k} className="flex justify-between gap-3"><dt className="text-slate-500">{k}</dt><dd className="text-right font-medium text-slate-800">{v}</dd></div>)}
        </dl>
        {task.description?.trim() && <p className="mt-3 whitespace-pre-wrap rounded-lg bg-slate-50 p-2.5 text-sm text-slate-600">{task.description}</p>}
        <div className="mt-4 space-y-2">
          {['PENDING', 'ASSIGNED'].includes(task.status) && (
            <button onClick={onAssign} className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
              <User className="h-4 w-4" /> {task.status === 'PENDING' ? 'Assign' : 'Reassign'}
            </button>
          )}
          {canSwitch && !switching && (
            <button onClick={() => setSwitching(true)} className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
              <Repeat className="h-4 w-4" /> {toStayover ? 'Guest is staying: make it a stayover clean' : 'Guest is leaving: make it a check-out clean'}
            </button>
          )}
          {switching && (
            <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-sm">
              <p className="text-amber-900">
                {toStayover
                  ? `Room ${task.room?.number} becomes a stayover clean and shows as a stayover. The reservation is not changed, so update it at the front desk.`
                  : `Room ${task.room?.number} becomes a check-out clean and shows as a check-out. The reservation is not changed, so update it at the front desk.`}
              </p>
              <div className="mt-2 flex gap-2">
                <button onClick={() => setSwitching(false)} className="btn btn-secondary flex-1">Keep it</button>
                <button onClick={() => change.mutate()} disabled={change.isPending} className="btn btn-primary flex-1">{change.isPending ? 'Changing…' : 'Change it'}</button>
              </div>
            </div>
          )}
          {canDelete(task) ? (
            <button onClick={onDelete} className="flex w-full items-center justify-center gap-2 rounded-lg border border-red-200 py-2 text-sm font-medium text-red-600 hover:bg-red-50">
              <Trash2 className="h-4 w-4" /> Delete task
            </button>
          ) : <p className="text-xs text-slate-500">Finished jobs are kept as cleaning records, so they can&apos;t be deleted.</p>}
        </div>
      </div>
    </div>
  );
}

function DuplicatesBanner({ propertyId }: { propertyId: string }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const { data } = useQuery({
    queryKey: ['task-duplicates', propertyId],
    queryFn: () => api.get(`/properties/${propertyId}/tasks/duplicates`).then(r => r.data),
    enabled: !!propertyId,
    refetchInterval: 60_000,
  });
  const merge = useMutation({
    mutationFn: () => api.post(`/properties/${propertyId}/tasks/merge-duplicates`).then(r => r.data),
    onSuccess: (r: any) => {
      toast.success(`Combined ${r.mergedTasks} duplicate task${r.mergedTasks === 1 ? '' : 's'}`);
      qc.invalidateQueries({ queryKey: ['tasks'] });
      qc.invalidateQueries({ queryKey: ['task-duplicates'] });
      qc.invalidateQueries({ queryKey: ['employee-workload'] });
      setOpen(false);
    },
    onError: (e: any) => toast.error(errorMessage(e, 'Could not combine the tasks.')),
  });
  if (!data?.extraTasks) return null;
  return (
    <>
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        <span className="font-medium">{data.extraTasks} duplicate task{data.extraTasks === 1 ? '' : 's'}</span>
        <span className="text-amber-800">The same room or area has the same job listed more than once.</span>
        <button onClick={() => setOpen(true)} className="ml-auto rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700">Review and combine</button>
      </div>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setOpen(false)}>
          <div className="w-full max-w-lg space-y-4 rounded-xl bg-white p-5 shadow-xl" onClick={e => e.stopPropagation()}>
            <h2 className="font-semibold text-slate-900">Combine duplicate tasks</h2>
            <p className="text-sm text-slate-600">Each group below becomes one task. Notes are joined, the highest priority is kept, and the extra copies are cancelled with a note in their history. Nothing is deleted.</p>
            <ul className="max-h-72 space-y-2 overflow-y-auto">
              {data.groups.map((g: any) => (
                <li key={g.keepId} className="rounded-lg border border-slate-100 p-3 text-sm">
                  <div className="flex items-center justify-between"><span className="font-medium text-slate-800">{g.place} · {TASK_TYPE_LABELS[g.type] ?? g.type}</span><span className="text-xs text-slate-400">{g.count} tasks → 1</span></div>
                  <div className="text-xs text-slate-400">{g.date} · {g.priority.toLowerCase()} priority</div>
                  {g.notes && <p className="mt-1 whitespace-pre-line rounded bg-amber-50 px-2 py-1 text-xs text-amber-800">{g.notes}</p>}
                </li>
              ))}
            </ul>
            <div className="flex gap-2">
              <button onClick={() => setOpen(false)} className="flex-1 rounded-lg border border-slate-200 py-2 text-sm text-slate-600">Not now</button>
              <button disabled={merge.isPending} onClick={() => merge.mutate()} className="flex-1 rounded-lg bg-brand-600 py-2 text-sm font-medium text-white disabled:opacity-60">{merge.isPending ? 'Combining…' : `Combine ${data.extraTasks + data.groups.length} into ${data.groups.length}`}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
