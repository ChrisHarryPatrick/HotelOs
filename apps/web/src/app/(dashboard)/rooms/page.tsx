'use client';
import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ErrorBox } from '@/components/ui/states';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from '@/store/auth';
import { api } from '@/lib/api';
import { ROOM_STATE, ROOM_STATUS_LABELS, ROOM_STATUS_COLORS, TASK_TYPE_LABELS, cn } from '@/lib/utils';
import { BedDouble, Bell, CheckCircle2, XCircle, X, Grid3X3, Users, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { OutOfOrderPanel, fmtDay } from '@/components/rooms/OutOfOrder';
import { SetStatusPanel } from '@/components/rooms/SetStatus';
import { JacuzziToggle } from '@/components/rooms/JacuzziToggle';
import { FeatureIcons, RoomTypeLine, RoomTypesPanel } from '@/components/rooms/RoomTypeInfo';
import { bedShort } from '@/lib/room-types';

const ALL_STATUSES = [
  'CHECKOUT_PENDING', 'DIRTY_VACANT', 'CLEANING_IN_PROGRESS',
  'CLEAN_AWAITING_INSPECTION', 'INSPECTED_READY', 'CLEAN_VACANT',
  'OCCUPIED_CLEAN', 'OCCUPIED_SERVICE_REQUIRED', 'OCCUPIED_CLEANING_IN_PROGRESS',
  'DO_NOT_DISTURB', 'MAINTENANCE_REQUIRED', 'OUT_OF_ORDER', 'OUT_OF_SERVICE',
];

const TASK_STATUS_COLOR: Record<string, string> = {
  PENDING: 'text-slate-400',
  ASSIGNED: 'text-blue-500',
  IN_PROGRESS: 'text-amber-500',
  COMPLETED: 'text-green-600',
  CANCELLED: 'text-slate-300 line-through',
};

function RoomHistoryModal({ room, propertyId, onClose }: { room: any; propertyId: string; onClose: () => void }) {
  const [histTab, setHistTab] = useState<'guests' | 'cleaning'>('guests');
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const { data: tasks = [], isLoading: loadingTasks } = useQuery({
    queryKey: ['room-tasks', propertyId, room.id],
    queryFn: () => api.get(`/properties/${propertyId}/tasks?roomId=${room.id}`).then(r => r.data),
    enabled: !!room.id,
  });

  const { data: reservations = [], isLoading: loadingRes } = useQuery({
    queryKey: ['room-reservations', propertyId, room.id],
    queryFn: () => api.get(`/properties/${propertyId}/reservations?roomId=${room.id}`).then(r => r.data),
    enabled: !!room.id,
  });

  const activeTasks = tasks.filter((t: any) => !['COMPLETED', 'CANCELLED'].includes(t.status));

  // Group cleaning tasks by date - keep only the best task per day (completed > in_progress > assigned > pending > cancelled)
  const STATUS_RANK: Record<string, number> = { COMPLETED: 0, IN_PROGRESS: 1, ASSIGNED: 2, PENDING: 3, CANCELLED: 4 };
  const cleaningByDate = new Map<string, any>();
  tasks
    .filter((t: any) => ['CLEANING_CHECKOUT', 'CLEANING_STAYOVER', 'CLEANING_DEEP', 'CLEANING_LIGHT'].includes(t.type))
    .forEach((t: any) => {
      const dateKey = new Date(t.createdAt).toLocaleDateString('en-US', { year: 'numeric', month: '2-digit', day: '2-digit' });
      const existing = cleaningByDate.get(dateKey);
      if (!existing || (STATUS_RANK[t.status] ?? 9) < (STATUS_RANK[existing.status] ?? 9)) {
        cleaningByDate.set(dateKey, t);
      }
    });
  const cleaningHistory = Array.from(cleaningByDate.values())
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const sortedReservations = [...reservations].sort((a: any, b: any) => new Date(b.checkIn).getTime() - new Date(a.checkIn).getTime());

  const fmtDate = (d: string) => new Date(String(d).slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-xl w-full max-w-md max-h-[85vh] flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <div>
            <h2 className="font-semibold text-slate-900">Room {room.number}</h2>
            <div className={cn('text-xs mt-0.5 inline-block px-2 py-0.5 rounded', ROOM_STATUS_COLORS[room.status] || 'bg-slate-100 text-slate-600')}>
              {ROOM_STATUS_LABELS[room.status] || room.status}
            </div>
          </div>
          <button autoFocus onClick={onClose} aria-label="Close" className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"><X className="w-4 h-4" /></button>
        </div>

        <div className="space-y-3 px-5 py-3 border-b border-slate-100">
          <RoomTypeLine room={room} />
          <SetStatusPanel room={room} propertyId={propertyId} unstartedJobs={tasks.filter((t: any) => ['PENDING', 'ASSIGNED'].includes(t.status) && !t.isLocked && ['CLEANING_CHECKOUT', 'CLEANING_STAYOVER', 'CLEANING_DEEP', 'CLEANING_LIGHT'].includes(t.type)).length} />
          <OutOfOrderPanel room={room} propertyId={propertyId} />
          <JacuzziToggle roomId={room.id} propertyId={propertyId} />
        </div>

        {activeTasks.length > 0 && (() => {
          const deduped = new Map<string, any>();
          activeTasks.forEach((t: any) => {
            const existing = deduped.get(t.type);
            if (!existing || new Date(t.createdAt) > new Date(existing.createdAt)) deduped.set(t.type, t);
          });
          return (
            <div className="px-5 py-2.5 bg-blue-50 border-b border-blue-100">
              <p className="text-xs font-semibold text-blue-700 mb-1">Active Tasks</p>
              {Array.from(deduped.values()).map((t: any) => (
                <div key={t.id} className="flex items-center justify-between text-xs py-0.5">
                  <span className="text-slate-700">{TASK_TYPE_LABELS[t.type] || t.type}</span>
                  <div className="flex items-center gap-2">
                    {t.assignedEmployee && <span className="text-slate-500">{t.assignedEmployee.firstName} {t.assignedEmployee.lastName}</span>}
                    <span className={cn('font-medium', TASK_STATUS_COLOR[t.status])}>{t.status.replace('_', ' ')}</span>
                  </div>
                </div>
              ))}
            </div>
          );
        })()}

        <div className="flex gap-1 px-5 pt-3 pb-0">
          <button onClick={() => setHistTab('guests')} className={cn('flex-1 py-2 text-xs font-semibold rounded-t-lg border-b-2 transition', histTab === 'guests' ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-400 hover:text-slate-600')}>
            Guest History
          </button>
          <button onClick={() => setHistTab('cleaning')} className={cn('flex-1 py-2 text-xs font-semibold rounded-t-lg border-b-2 transition', histTab === 'cleaning' ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-400 hover:text-slate-600')}>
            Cleaning Attendant
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-3">

          {histTab === 'guests' && (
            <>
              {loadingRes ? (
                <div className="space-y-2">{[...Array(3)].map((_, i) => <div key={i} className="h-14 bg-slate-100 rounded animate-pulse" />)}</div>
              ) : sortedReservations.length === 0 ? (
                <p className="text-sm text-slate-400 text-center py-10">No guest history for this room</p>
              ) : sortedReservations.map((r: any) => (
                <div key={r.id} className="py-3 border-b border-slate-50 last:border-0">
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-800 text-sm">{r.guestName}</span>
                        {r.isVip && <span className="text-[9px] font-bold bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded">VIP</span>}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {fmtDate(r.checkIn)} → {fmtDate(r.checkOut)}
                      </div>
                      {r.guestCount > 1 && <div className="text-xs text-slate-400 mt-0.5">{r.guestCount} guests</div>}
                      {r.specialRequests && <div className="text-xs text-slate-400 mt-0.5 italic">"{r.specialRequests}"</div>}
                    </div>
                    <div className="text-right flex-shrink-0 ml-3">
                      <span className={cn('text-xs px-2 py-0.5 rounded-full font-medium',
                        r.status === 'CHECKED_IN' ? 'bg-green-100 text-green-700' :
                        r.status === 'CHECKED_OUT' ? 'bg-slate-100 text-slate-500' :
                        r.status === 'CONFIRMED' ? 'bg-blue-100 text-blue-700' :
                        'bg-red-100 text-red-500'
                      )}>
                        {r.status.replace('_', ' ')}
                      </span>
                      <div className="text-xs text-slate-400 mt-1">
                        {Math.ceil((new Date(r.checkOut).getTime() - new Date(r.checkIn).getTime()) / 86_400_000)} nights
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </>
          )}

          {histTab === 'cleaning' && (
            <>
              {loadingTasks ? (
                <div className="space-y-2">{[...Array(3)].map((_, i) => <div key={i} className="h-10 bg-slate-100 rounded animate-pulse" />)}</div>
              ) : cleaningHistory.length === 0 ? (
                <p className="text-sm text-slate-400 text-center py-10">No cleaning history yet</p>
              ) : cleaningHistory.map((t: any) => {
                const dateLabel = new Date(t.createdAt).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
                const isNotCleaned = t.status === 'CANCELLED';
                const isActive = ['PENDING', 'ASSIGNED', 'IN_PROGRESS'].includes(t.status);
                return (
                  <div key={t.id} className={cn('flex items-center gap-3 py-2.5 border-b border-slate-50 last:border-0', isNotCleaned ? 'opacity-70' : '')}>
                    <div className="flex-shrink-0">
                      {t.status === 'COMPLETED' && <CheckCircle2 className="w-4 h-4 text-green-500" />}
                      {isNotCleaned && <XCircle className="w-4 h-4 text-red-400" />}
                      {isActive && <div className="w-4 h-4 rounded-full border-2 border-blue-400" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-semibold text-slate-700">{dateLabel}</div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {t.assignedEmployee
                          ? <>{t.assignedEmployee.firstName} {t.assignedEmployee.lastName} · {TASK_TYPE_LABELS[t.type] || t.type}</>
                          : <span className="italic text-slate-400">Unassigned · {TASK_TYPE_LABELS[t.type] || t.type}</span>
                        }
                      </div>
                    </div>
                    <div className="text-right flex-shrink-0">
                      {isNotCleaned
                        ? <span className="text-xs font-bold text-red-500">NOT CLEANED</span>
                        : t.status === 'COMPLETED'
                          ? <span className="text-xs text-green-600">{t.completedAt ? new Date(t.completedAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }) : '✓'}</span>
                          : <span className="text-xs text-blue-500 capitalize">{t.status.toLowerCase().replace('_', ' ')}</span>
                      }
                    </div>
                  </div>
                );
              })}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function RoomCard({ room, propertyId, onInspectPass, onInspectFail, onRequestService, onClick }: {
  room: any; propertyId: string;
  onInspectPass: () => void; onInspectFail: () => void;
  onRequestService: () => void; onClick: () => void;
}) {
  const activeTasks = room.tasks?.filter((t: any) => !['COMPLETED', 'CANCELLED'].includes(t.status)) ?? [];
  const cleanerTask = room.tasks?.find((t: any) =>
    t.assignedEmployee && ['ASSIGNED', 'IN_PROGRESS'].includes(t.status)
  ) ?? room.tasks?.find((t: any) => t.status === 'COMPLETED' && t.assignedEmployee);
  const cleaner = cleanerTask?.assignedEmployee;
  const cleanerIsActive = cleanerTask && ['ASSIGNED', 'IN_PROGRESS'].includes(cleanerTask.status);
  const isAwaitingInspection = room.status === 'CLEAN_AWAITING_INSPECTION';
  const hasServiceRequest = activeTasks.some((t: any) => t.type === 'CLEANING_STAYOVER');
  const ooo = room.outOfOrderPeriods?.[0];

  const state = ROOM_STATE[room.status];
  const label = ROOM_STATUS_LABELS[room.status] || room.status;
  const canRequest = ['OCCUPIED_CLEAN', 'OCCUPIED_SERVICE_REQUIRED'].includes(room.status) && !hasServiceRequest;
  const backOn = ooo ? new Date(String(ooo.endDate).slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : '';
  const action = 'flex h-7 flex-1 items-center justify-center gap-1 rounded-md text-[11px] font-semibold';

  return (
    <div className="flex flex-col gap-1">
      <button type="button" onClick={onClick}
        aria-label={`Room ${room.number}, ${label}${cleaner ? `, ${cleaner.firstName} ${cleaner.lastName}` : ''}`}
        title={ooo ? `Out of order until ${fmtDay(String(ooo.endDate).slice(0, 10))}: ${ooo.reason}` : label}
        className={cn('flex min-h-[4.25rem] flex-col rounded-lg border px-2 py-1.5 text-left transition hover:brightness-95', state?.tile ?? 'bg-white border-line')}>
        <span className="flex w-full items-center justify-between gap-1">
          <span className="num text-lg font-semibold leading-none">{room.number}</span>
          {cleaner && (
            <span className={cn('rounded px-1 text-[10px] font-bold leading-4', cleanerIsActive ? 'bg-slate-900 text-white' : 'opacity-60')}>
              {cleaner.firstName[0]}{cleaner.lastName[0]}
            </span>
          )}
        </span>
        <span className="mt-1 flex w-full items-center gap-1 text-[10px] font-semibold leading-none opacity-70">
          {bedShort(room.roomType?.bedConfiguration) && <span title={`${room.roomType.bedConfiguration} bed${room.roomType.bedConfiguration.startsWith('1') ? '' : 's'}`}>{bedShort(room.roomType.bedConfiguration)}</span>}
          <FeatureIcons room={room} />
        </span>
        <span className="mt-auto flex w-full items-center justify-between gap-1 pt-1.5 text-[11px] font-bold uppercase leading-none tracking-wide">
          <span className="truncate">{ooo ? `OOO · ${backOn}` : state?.short ?? label}</span>
          {hasServiceRequest && !isAwaitingInspection && <Bell className="h-3 w-3 flex-shrink-0" aria-label="Service requested" />}
        </span>
      </button>

      {isAwaitingInspection && (
        <div className="flex gap-1">
          <button type="button" onClick={onInspectPass} aria-label={`Room ${room.number} passed inspection`} className={cn(action, 'bg-green-600 text-white hover:bg-green-700')}><CheckCircle2 className="h-3.5 w-3.5" />Pass</button>
          <button type="button" onClick={onInspectFail} aria-label={`Room ${room.number} needs cleaning again`} className={cn(action, 'border border-line bg-white text-red-700 hover:bg-red-50')}><XCircle className="h-3.5 w-3.5" />Redo</button>
        </div>
      )}
      {canRequest && (
        <button type="button" onClick={onRequestService} aria-label={`Guest in room ${room.number} asked for service`}
          className={cn(action, 'border border-line bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900')}><Bell className="h-3 w-3" />Request</button>
      )}
    </div>
  );
}

function HousekeeperView({ workload, onRoomClick }: { workload: any[]; onRoomClick: (room: any) => void }) {
  const housekeepers = workload?.filter((e: any) =>
    !e.jobRole?.toLowerCase().includes('laundry') && e.taskCount > 0
  ) ?? [];
  const laundry = workload?.filter((e: any) => e.jobRole?.toLowerCase().includes('laundry') && e.schedule) ?? [];

  if (housekeepers.length === 0) {
    return (
      <div className="text-center py-16 text-slate-400">
        <Users className="w-10 h-10 mx-auto mb-3 opacity-30" />
        <p>No room assignments yet - use “Create today’s jobs” on the Tasks page</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {housekeepers.map((emp: any) => {
        const done = emp.completedCount;
        const total = emp.taskCount;
        const pct = total > 0 ? Math.round((done / total) * 100) : 0;
        return (
          <div key={emp.id} className="bg-white rounded-xl border border-slate-100 shadow-sm p-5">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-full bg-brand-100 text-brand-700 flex items-center justify-center text-sm font-semibold">
                  {emp.name.split(' ').map((n: string) => n[0]).join('')}
                </div>
                <div>
                  <div className="font-semibold text-slate-900">{emp.name}</div>
                  <div className="text-xs text-slate-500">{emp.jobRole}</div>
                </div>
              </div>
              <div className="text-right">
                <div className="text-lg font-bold text-slate-900">{done}/{total}</div>
                <div className="text-xs text-slate-400">rooms done</div>
              </div>
            </div>

            <div className="w-full bg-slate-100 rounded-full h-1.5 mb-3">
              <div className="bg-green-500 h-1.5 rounded-full transition-all" style={{ width: `${pct}%` }} />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {emp.tasks.sort((a: any, b: any) => {
                const na = parseInt(a.room?.number?.replace(/\D/g, '') || '0');
                const nb = parseInt(b.room?.number?.replace(/\D/g, '') || '0');
                return na - nb;
              }).map((task: any) => (
                <button
                  key={task.id}
                  onClick={() => task.room && onRoomClick({ id: task.room.id, number: task.room.number, status: task.room.status })}
                  title={`Rm ${task.room?.number} - ${task.status}`}
                  className={cn(
                    'px-2 py-1 rounded text-xs font-semibold border transition',
                    task.status === 'COMPLETED' ? 'bg-green-50 border-green-200 text-green-700' :
                    task.status === 'IN_PROGRESS' ? 'bg-amber-50 border-amber-200 text-amber-700' :
                    task.status === 'ASSIGNED' ? 'bg-blue-50 border-blue-200 text-blue-700' :
                    'bg-slate-50 border-slate-200 text-slate-500'
                  )}
                >
                  {task.room?.number ?? '—'}
                </button>
              ))}
            </div>
          </div>
        );
      })}

      {laundry.length > 0 && (
        <div className="bg-sky-50 rounded-xl border border-sky-100 p-4">
          <p className="text-xs font-semibold text-sky-700 mb-2">Laundry</p>
          {laundry.map((emp: any) => (
            <div key={emp.id} className="flex items-center gap-2 text-sm text-sky-800">
              <div className="w-6 h-6 rounded-full bg-sky-100 text-sky-700 flex items-center justify-center text-xs font-semibold">
                {emp.name.split(' ').map((n: string) => n[0]).join('')}
              </div>
              {emp.name} <span className="text-xs text-sky-500">on shift</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Rooms() {
  const user = useAuthStore(s => s.user);
  const propertyId = user?.propertyId;
  const qc = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [viewMode, setViewMode] = useState<'grid' | 'housekeeper'>('grid');
  const [roomModal, setRoomModal] = useState<any>(null);
  const [selectedHk, setSelectedHk] = useState<string | null>(null);
  const router = useRouter();
  const params = useSearchParams();
  const wantedState = params.get('state');
  const wantedRoom = params.get('room');
  useEffect(() => { if (wantedState) { setStatusFilter(wantedState); setViewMode('grid'); } }, [wantedState]);

  const today = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; })();

  const syncMutation = useMutation({
    mutationFn: async () => {
      const base = `/properties/${propertyId}/reservations/import/room-sync?date=${today}`;
      const { data: preview } = await api.get(base);
      if (!preview.fixes.length) return { fixed: 0 };
      const list = preview.fixes.map((f: any) => `Room ${f.roomNumber}: ${(ROOM_STATUS_LABELS as any)[f.from] ?? f.from} → ${(ROOM_STATUS_LABELS as any)[f.to] ?? f.to}`).join('\n');
      if (!window.confirm(`These rooms contradict their reservations. Correct them?\n\n${list}`)) return { fixed: -1 };
      return (await api.post(base)).data;
    },
    onSuccess: (data: any) => {
      if (data.fixed === -1) return;
      if (data.fixed === 0) { toast.success('Every room status already matches its reservation'); return; }
      qc.invalidateQueries({ queryKey: ['floor-view', propertyId] });
      qc.invalidateQueries({ queryKey: ['employee-workload', propertyId] });
      toast.success(`${data.fixed} room status${data.fixed === 1 ? '' : 'es'} corrected`);
    },
    onError: (err: any) => toast.error(err?.response?.data?.message ?? 'Could not check room statuses'),
  });

  const { data: floors, isLoading, isError, refetch } = useQuery({
    queryKey: ['floor-view', propertyId, today],
    queryFn: () => api.get(`/properties/${propertyId}/dashboard/floor-view?date=${today}`).then(r => r.data),
    enabled: !!propertyId,
    refetchInterval: 30_000,
  });

  const { data: workload } = useQuery({
    queryKey: ['employee-workload', propertyId, today],
    queryFn: () => api.get(`/properties/${propertyId}/dashboard/employee-workload?date=${today}`).then(r => r.data),
    enabled: !!propertyId,
    staleTime: 30_000,
  });

  useEffect(() => {
    if (!wantedRoom || !floors) return;
    const found = floors.flatMap((f: any) => f.rooms).find((r: any) => r.id === wantedRoom);
    if (found) setRoomModal(found);
    else toast.info('That room is not on a floor yet, so it is not shown here.');
    router.replace('/rooms', { scroll: false });
  }, [wantedRoom, floors, router]);

  const statusMut = useMutation({
    mutationFn: ({ roomId, status }: { roomId: string; status: string }) =>
      api.patch(`/properties/${propertyId}/rooms/${roomId}/status`, { status }).then(r => r.data),
    onSuccess: (_, { status }) => {
      qc.invalidateQueries({ queryKey: ['floor-view', propertyId] });
      qc.refetchQueries({ queryKey: ['floor-view', propertyId] });
      toast.success(status === 'CLEAN_VACANT' ? 'Room passed inspection - marked clean ✓' : 'Room sent for re-clean');
    },
    onError: (err: any) => toast.error(err?.response?.data?.message ?? 'Failed to update room'),
  });

  const requestMut = useMutation({
    mutationFn: (room: any) => api.post(`/properties/${propertyId}/tasks`, {
      type: 'CLEANING_STAYOVER',
      title: `Guest Request – Rm ${room.number}`,
      priority: 'HIGH',
      roomId: room.id,
      description: 'Guest requested housekeeping service',
    }).then(r => r.data),
    onSuccess: (_, room) => {
      qc.invalidateQueries({ queryKey: ['floor-view', propertyId] });
      qc.refetchQueries({ queryKey: ['floor-view', propertyId] });
      toast.success(`Service requested for Rm ${room.number}`);
    },
    onError: () => toast.error('Failed to request service'),
  });

  if (isLoading) {
    return (
      <div className="space-y-4" role="status" aria-label="Loading rooms">
        <div className="skeleton h-9 w-48" />
        <div className="skeleton h-8" />
        {[0, 1, 2].map(i => <div key={i} className="skeleton h-40" />)}
      </div>
    );
  }
  if (isError && !floors) return <ErrorBox message="The rooms could not load." onRetry={() => refetch()} />;

  const allRooms: any[] = floors?.flatMap((f: any) => f.rooms) ?? [];
  const wanted = statusFilter.split(',');
  const filteredFloors = floors?.map((floor: any) => ({
    ...floor,
    rooms: floor.rooms.filter((r: any) => statusFilter === 'all' || wanted.includes(r.status)),
  })).filter((f: any) => f.rooms.length > 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Rooms</h1>
          <p className="text-slate-500 text-sm mt-0.5">
            {viewMode === 'grid' ? `${allRooms.length} rooms · select one for guest and cleaning history` : 'Today\'s room assignments by housekeeper'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex bg-slate-100 p-1 rounded-lg">
            <button onClick={() => setViewMode('grid')} className={cn('p-1.5 rounded transition', viewMode === 'grid' ? 'bg-white shadow-sm' : 'text-slate-400 hover:text-slate-600')} title="Grid view" aria-label="Grid view" aria-pressed={viewMode === 'grid'}>
              <Grid3X3 className="w-4 h-4" />
            </button>
            <button onClick={() => setViewMode('housekeeper')} className={cn('p-1.5 rounded transition', viewMode === 'housekeeper' ? 'bg-white shadow-sm' : 'text-slate-400 hover:text-slate-600')} title="By housekeeper" aria-label="By housekeeper" aria-pressed={viewMode === 'housekeeper'}>
              <Users className="w-4 h-4" />
            </button>
          </div>
          <button onClick={() => syncMutation.mutate()} disabled={syncMutation.isPending}
            title="Compare every room's status with its reservation (guest checked in, checked out) and correct mismatches"
            className="btn btn-secondary">
            <RefreshCw className={cn('w-4 h-4', syncMutation.isPending && 'animate-spin')} /> Sync with reservations
          </button>
          <Link href="/tasks" className="btn btn-primary">Assign rooms</Link>
        </div>
      </div>

      {viewMode === 'housekeeper' && (
        <HousekeeperView workload={workload ?? []} onRoomClick={setRoomModal} />
      )}

      {viewMode === 'grid' && (
        <>
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Show rooms by state">
            <button onClick={() => setStatusFilter('all')} aria-pressed={statusFilter === 'all'}
              className={cn('flex h-8 items-center gap-2 rounded-lg border px-3 text-xs font-semibold', statusFilter === 'all' ? 'border-slate-900 bg-slate-900 text-white' : 'border-line bg-white text-slate-600 hover:border-slate-300')}>
              All <span className="num opacity-70">{allRooms.length}</span>
            </button>
            {ALL_STATUSES.map(s => {
              const n = allRooms.filter(r => r.status === s).length;
              const on = statusFilter !== 'all' && wanted.includes(s);
              if (!n && !on) return null;
              return (
                <button key={s} onClick={() => setStatusFilter(statusFilter === s ? 'all' : s)} aria-pressed={on}
                  className={cn('flex h-8 items-center gap-2 rounded-lg border px-3 text-xs font-semibold', on ? 'border-slate-900 bg-white text-slate-900 ring-1 ring-slate-900' : 'border-line bg-white text-slate-600 hover:border-slate-300')}>
                  <span className={cn('h-2.5 w-2.5 rounded-[3px]', ROOM_STATE[s]?.dot)} />
                  {ROOM_STATUS_LABELS[s]} <span className="num text-slate-400">{n}</span>
                </button>
              );
            })}
          </div>

          {workload && workload.filter((e: any) => e.schedule && e.schedule.notes !== 'LAUNDRY' && !e.schedule.notes?.toLowerCase().includes('laundry') && e.tasks.some((t: any) => ['CLEANING_CHECKOUT','CLEANING_STAYOVER'].includes(t.type))).length > 0 && (
            <div className="bg-white rounded-xl border border-slate-100 shadow-sm p-4">
              <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-3 flex items-center gap-2">
                <Users className="w-3.5 h-3.5" /> Housekeepers Today
              </h3>
              <div className="flex flex-wrap gap-2">
                {workload
                  .filter((e: any) => e.schedule && e.schedule.notes !== 'LAUNDRY' && !e.schedule.notes?.toLowerCase().includes('laundry') && e.tasks.some((t: any) => ['CLEANING_CHECKOUT','CLEANING_STAYOVER'].includes(t.type)))
                  .map((emp: any) => {
                    const checkouts = emp.tasks.filter((t: any) => t.type === 'CLEANING_CHECKOUT').length;
                    const stayovers = emp.tasks.filter((t: any) => t.type === 'CLEANING_STAYOVER').length;
                    const done = emp.tasks.filter((t: any) => t.status === 'COMPLETED').length;
                    const isSelected = selectedHk === emp.id;
                    return (
                      <button key={emp.id}
                        onClick={() => setSelectedHk(isSelected ? null : emp.id)}
                        className={cn('flex items-center gap-2 px-3 py-2 rounded-lg border text-sm transition', isSelected ? 'border-brand-400 bg-brand-50 text-brand-800' : 'border-slate-200 hover:border-slate-300 text-slate-700 hover:bg-slate-50')}
                      >
                        <div className="w-6 h-6 rounded-full bg-brand-100 text-brand-700 flex items-center justify-center text-xs font-bold flex-shrink-0">
                          {emp.name.split(' ').map((n: string) => n[0]).join('')}
                        </div>
                        <div className="text-left">
                          <div className="font-medium text-xs">{emp.name}</div>
                          <div className="text-[10px] text-slate-400">
                            <span className="text-amber-600 font-semibold">{checkouts} CO</span>
                            {' · '}
                            <span className="text-blue-600 font-semibold">{stayovers} SO</span>
                            {' · '}
                            {done}/{emp.taskCount} done
                          </div>
                        </div>
                      </button>
                    );
                  })
                }
              </div>

              {selectedHk && (() => {
                const emp = workload.find((e: any) => e.id === selectedHk);
                if (!emp) return null;
                const cleanTasks = emp.tasks.filter((t: any) => ['CLEANING_CHECKOUT','CLEANING_STAYOVER'].includes(t.type));
                const checkouts = cleanTasks.filter((t: any) => t.type === 'CLEANING_CHECKOUT');
                const stayovers = cleanTasks.filter((t: any) => t.type === 'CLEANING_STAYOVER');
                const sortByRoom = (arr: any[]) => [...arr].sort((a, b) =>
                  (parseInt(a.room?.number?.replace(/\D/g,'') || '0')) - (parseInt(b.room?.number?.replace(/\D/g,'') || '0'))
                );
                return (
                  <div className="mt-3 pt-3 border-t border-slate-100">
                    <div className="flex items-center gap-4 mb-3">
                      <div className="text-sm font-semibold text-slate-800">{emp.name}</div>
                      <div className="flex gap-3 text-xs">
                        <span className="px-2 py-0.5 bg-amber-50 text-amber-700 rounded font-semibold border border-amber-100">
                          {checkouts.length} Checkouts
                        </span>
                        <span className="px-2 py-0.5 bg-blue-50 text-blue-700 rounded font-semibold border border-blue-100">
                          {stayovers.length} Stayovers
                        </span>
                        <span className="px-2 py-0.5 bg-slate-50 text-slate-600 rounded border border-slate-100">
                          ~{Math.round(cleanTasks.reduce((s: number, t: any) => s + (t.estimatedMinutes ?? 0), 0) / 60 * 10) / 10}h est.
                        </span>
                      </div>
                    </div>
                    {checkouts.length > 0 && (
                      <div className="mb-2">
                        <div className="text-[10px] font-semibold text-amber-600 uppercase tracking-wide mb-1">Checkout Cleans</div>
                        <div className="flex flex-wrap gap-1.5">
                          {sortByRoom(checkouts).map((t: any) => (
                            <button key={t.id} onClick={() => t.room && setRoomModal({ id: t.room.id, number: t.room.number, status: t.room.status })}
                              className={cn('px-2 py-1 text-xs font-semibold rounded border transition',
                                t.status === 'COMPLETED' ? 'bg-green-50 border-green-200 text-green-700' :
                                t.status === 'IN_PROGRESS' ? 'bg-amber-50 border-amber-200 text-amber-700' :
                                'bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100'
                              )}>
                              Rm {t.room?.number}
                              {t.status === 'COMPLETED' && ' ✓'}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    {stayovers.length > 0 && (
                      <div>
                        <div className="text-[10px] font-semibold text-blue-600 uppercase tracking-wide mb-1">Stayover Service</div>
                        <div className="flex flex-wrap gap-1.5">
                          {sortByRoom(stayovers).map((t: any) => (
                            <button key={t.id} onClick={() => t.room && setRoomModal({ id: t.room.id, number: t.room.number, status: t.room.status })}
                              className={cn('px-2 py-1 text-xs font-semibold rounded border transition',
                                t.status === 'COMPLETED' ? 'bg-green-50 border-green-200 text-green-700' :
                                t.status === 'IN_PROGRESS' ? 'bg-blue-100 border-blue-300 text-blue-800' :
                                'bg-blue-50 border-blue-200 text-blue-700 hover:bg-blue-100'
                              )}>
                              Rm {t.room?.number}
                              {t.status === 'COMPLETED' && ' ✓'}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          )}

          {filteredFloors?.length === 0 && (
            <div className="text-center py-16 text-slate-400">
              <BedDouble className="w-10 h-10 mx-auto mb-3 opacity-30" />
              <p>No rooms match the selected filter</p>
            </div>
          )}

          {filteredFloors?.map((floor: any) => (
            <div key={floor.id} className="bg-white rounded-xl border border-slate-100 shadow-sm p-5">
              <div className="flex items-center gap-3 mb-4">
                <h2 className="font-semibold text-slate-800">{floor.name}</h2>
                <span className="text-xs text-slate-400">{floor.rooms.length} room{floor.rooms.length !== 1 ? 's' : ''}</span>
              </div>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(6rem,1fr))] items-start gap-2">
                {floor.rooms.map((room: any) => (
                  <RoomCard
                    key={room.id}
                    room={room}
                    propertyId={propertyId!}
                    onInspectPass={() => statusMut.mutate({ roomId: room.id, status: 'CLEAN_VACANT' })}
                    onInspectFail={() => statusMut.mutate({ roomId: room.id, status: 'DIRTY_VACANT' })}
                    onRequestService={() => requestMut.mutate(room)}
                    onClick={() => setRoomModal(room)}
                  />
                ))}
              </div>
            </div>
          ))}

          <RoomTypesPanel propertyId={propertyId!} />

          <p className="text-xs text-slate-500">Dark initials are cleaning that room now; faded initials cleaned it last. <Bell className="inline h-3 w-3" /> means service was requested.</p>
        </>
      )}

      {roomModal && (
        <RoomHistoryModal
          room={floors?.flatMap((f: any) => f.rooms).find((r: any) => r.id === roomModal.id) ?? roomModal}
          propertyId={propertyId!}
          onClose={() => setRoomModal(null)}
        />
      )}
    </div>
  );
}

export default function RoomsPage() {
  return <Suspense fallback={null}><Rooms /></Suspense>;
}
