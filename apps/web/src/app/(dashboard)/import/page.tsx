'use client';
import { useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, CheckCircle2, FileUp, Loader2, Pencil } from 'lucide-react';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/store/auth';
import { GuestHistory } from '@/components/import/GuestHistory';

type Room = { id: string; number: string; typeCode: string | null };
type Candidate = { id: string; number: string; reason: string };
type StayRow = {
  confirmNumber: string; displayName: string; roomType: string; arrive: string; depart: string; nights: number;
  stage: 'IN_HOUSE' | 'CHECKED_OUT' | 'PRE_ARRIVAL' | 'NONE' | null;
  state: 'MATCHED' | 'LINKED' | 'NEW';
  autoRoomId: string | null; source: 'REPORT' | 'EXISTING' | 'TURNOVER' | null; suggestedRoomId: string | null;
  candidates: Candidate[]; previousRoomNumber: string | null; conflict: string | null; changes: string[]; returningRoomNumber: string | null;
};
type Turnover = { departingConfirm: string; arrivingConfirm: string; displayName: string; sameRoomType: boolean; confidence: number; roomNumber: string | null; arrivingRoomNumber: string | null; sameRoom: boolean | null; date: string; level: 'STRONG' | 'LIKELY' | 'POSSIBLE'; reasons: string[]; priorDecision: 'SAME' | 'DIFFERENT' | null };
type Absent = { reservationId: string; roomNumber: string; checkIn: string; checkOut: string; status: string; probablyPendingRow: boolean; conflictsWithReport: boolean };
type CancelledActive = { reservationId: string; roomNumber: string; checkIn: string; checkOut: string };
type RoomStatusFix = { roomId: string; roomNumber: string; from: string; to: string };
type Preview = {
  roomStatusFixes: RoomStatusFix[];
  kind: 'GUEST_LIST' | 'IN_HOUSE_SUMMARY'; hotel: string | null; reportDate: string;
  totals: { rows: number; matched: number; linkedByDates: number; needRoom: number; turnovers: number; absent: number; cancelled: number };
  stays: StayRow[]; turnovers: Turnover[]; absent: Absent[]; cancelledActive: CancelledActive[]; warnings: string[]; rooms: Room[];
};
type CurrentStay = { id: string; displayName: string; confirmNumber: string | null; roomId: string; roomNumber: string; typeCode: string | null; checkIn: string; checkOut: string; status: string };

const STATUS_TEXT: Record<string, string> = {
  DIRTY_VACANT: 'dirty/vacant', CHECKOUT_PENDING: 'check-out', CLEAN_VACANT: 'clean/vacant', INSPECTED_READY: 'ready',
  OCCUPIED_CLEAN: 'occupied', OCCUPIED_SERVICE_REQUIRED: 'occupied, service due',
};

const STAGE_LABEL: Record<string, { text: string; cls: string }> = {
  IN_HOUSE: { text: 'In house', cls: 'bg-green-50 text-green-700' },
  CHECKED_OUT: { text: 'Checked out', cls: 'bg-gray-100 text-gray-600' },
  PRE_ARRIVAL: { text: 'Arriving', cls: 'bg-blue-50 text-blue-700' },
  NONE: { text: 'Arriving', cls: 'bg-blue-50 text-blue-700' },
};

function fmt(d: string) {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(y, m - 1, day).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function errMessage(e: any) {
  const m = e?.response?.data?.message;
  return Array.isArray(m) ? m.join(', ') : m || e?.message || 'Something went wrong';
}

// Room picker: rooms of the stay's own type first, then every other room, so any room can still be chosen by hand.
function RoomSelect({ rooms, type, value, onChange, disabled, invalid }: { rooms: Room[]; type: string | null; value: string; onChange: (id: string) => void; disabled?: boolean; invalid?: boolean }) {
  const same = rooms.filter(r => r.typeCode === type);
  const other = rooms.filter(r => r.typeCode !== type);
  return (
    <select value={value} disabled={disabled} onChange={e => onChange(e.target.value)}
      className={cn('border rounded-lg px-2 py-1 text-sm bg-white disabled:bg-gray-50', invalid ? 'border-red-400' : 'border-gray-300')}>
      <option value="">Choose room…</option>
      <optgroup label={type ? `${type} rooms` : 'Rooms'}>
        {same.map(r => <option key={r.id} value={r.id}>{r.number}</option>)}
      </optgroup>
      {other.length > 0 && (
        <optgroup label="Other room types">
          {other.map(r => <option key={r.id} value={r.id}>{r.number} · {r.typeCode ?? '?'}</option>)}
        </optgroup>
      )}
    </select>
  );
}

export default function ImportPage() {
  const user = useAuthStore(s => s.user);
  const propertyId = user?.propertyId;
  const queryClient = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [room, setRoom] = useState<Record<string, string>>({});
  const [verified, setVerified] = useState<Record<string, boolean>>({});
  const [separate, setSeparate] = useState<Record<string, boolean>>({});
  const [close, setClose] = useState<Record<string, boolean>>({});
  const [cancel, setCancel] = useState<Record<string, boolean>>({});
  const [onlyAttention, setOnlyAttention] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [search, setSearch] = useState('');
  const [edits, setEdits] = useState<Record<string, string>>({});

  const url = `/properties/${propertyId}/reservations/import`;

  const previewMutation = useMutation({
    mutationFn: async (f: File) => {
      const fd = new FormData();
      fd.append('file', f);
      return (await api.post(`${url}/preview`, fd, { headers: { 'Content-Type': 'multipart/form-data' } })).data as Preview;
    },
    onSuccess: data => {
      setPreview(data);
      setResult(null);
      const initial: Record<string, string> = {};
      data.stays.forEach(s => { const r = s.autoRoomId ?? s.suggestedRoomId; if (r) initial[s.confirmNumber] = r; });
      setRoom(initial);
      setVerified(Object.fromEntries(data.turnovers.filter(t => t.priorDecision === 'SAME').map(t => [t.arrivingConfirm, true])));
      setSeparate(Object.fromEntries(data.turnovers.filter(t => t.priorDecision === 'DIFFERENT').map(t => [t.arrivingConfirm, true])));
      setClose(Object.fromEntries(data.absent.filter(a => a.conflictsWithReport).map(a => [a.reservationId, true])));
      setCancel(Object.fromEntries(data.cancelledActive.map(a => [a.reservationId, true])));
    },
    onError: e => toast.error(errMessage(e)),
  });

  const assignments = useMemo(() => {
    const out: Record<string, string> = {};
    preview?.stays.forEach(s => {
      const chosen = room[s.confirmNumber];
      if (chosen && chosen !== s.autoRoomId) out[s.confirmNumber] = chosen;
    });
    return out;
  }, [preview, room]);

  const commitMutation = useMutation({
    mutationFn: async () => {
      const fd = new FormData();
      fd.append('file', file!);
      fd.append('decisions', JSON.stringify({
        assignments,
        confirmedTurnovers: Object.keys(verified).filter(k => verified[k]),
        separateTurnovers: Object.keys(separate).filter(k => separate[k]),
        closeReservationIds: Object.keys(close).filter(k => close[k]),
        cancelReservationIds: Object.keys(cancel).filter(k => cancel[k]),
        applyDateMatches: true,
      }));
      return (await api.post(`${url}/commit`, fd, { headers: { 'Content-Type': 'multipart/form-data' } })).data;
    },
    onSuccess: data => {
      setResult(data);
      setPreview(null);
      setFile(null);
      if (fileRef.current) fileRef.current.value = '';
      queryClient.invalidateQueries({ queryKey: ['current-stays'] });
      toast.success('Reservations imported');
    },
    onError: e => toast.error(errMessage(e)),
  });

  const stays = useQuery({
    queryKey: ['current-stays', propertyId],
    queryFn: async () => (await api.get(`${url}/stays`)).data as { today: string; rooms: Room[]; stays: CurrentStay[] },
    enabled: !!propertyId,
  });

  const moveMutation = useMutation({
    mutationFn: async (v: { id: string; roomId: string }) => (await api.put(`${url}/stays/${v.id}/room`, { roomId: v.roomId })).data,
    onSuccess: (data, v) => {
      toast.success(`Moved to room ${data.roomNumber}`);
      setEdits(e => { const n = { ...e }; delete n[v.id]; return n; });
      queryClient.invalidateQueries({ queryKey: ['current-stays'] });
    },
    onError: e => toast.error(errMessage(e)),
  });

  const clashingRoom = (s: StayRow) => {
    const id = room[s.confirmNumber];
    if (!id) return false;
    return preview!.stays.some(o => o.confirmNumber !== s.confirmNumber && room[o.confirmNumber] === id && o.arrive < s.depart && s.arrive < o.depart);
  };
  const anyClash = preview?.stays.some(clashingRoom) ?? false;
  const roomsNo = (id?: string) => preview?.rooms.find(r => r.id === id)?.number ?? '';
  const unassigned = preview ? preview.stays.filter(s => s.state === 'NEW' && !room[s.confirmNumber]).length : 0;

  const attention = (s: StayRow) => !room[s.confirmNumber] || s.changes.includes('room') || room[s.confirmNumber] !== s.autoRoomId || !!s.conflict || s.state === 'NEW';
  const visibleStays = (preview?.stays ?? [])
    .filter(s => !onlyAttention || attention(s))
    .sort((a, b) => Number(!!room[a.confirmNumber]) - Number(!!room[b.confirmNumber]) || (parseInt(roomsNo(room[a.confirmNumber]), 10) || 0) - (parseInt(roomsNo(room[b.confirmNumber]), 10) || 0));

  const needle = search.trim().toLowerCase();
  const visibleCurrent = (stays.data?.stays ?? []).filter(s => !needle || s.roomNumber.includes(needle) || s.displayName.toLowerCase().includes(needle));

  function choose(f: File | null) {
    setFile(f);
    setPreview(null);
    setResult(null);
    if (f) previewMutation.mutate(f);
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2"><FileUp className="w-6 h-6 text-brand-600" />Import Reservations</h1>
        <p className="text-sm text-gray-500 mt-1">Upload today&apos;s <b>Standard Guest List</b> PDF (it has room numbers) or the In House Summary. You can review and change every room before anything is saved.</p>
      </div>

      <div className="bg-white border border-gray-200 rounded-xl p-5">
        <input ref={fileRef} type="file" accept="application/pdf,.pdf" onChange={e => choose(e.target.files?.[0] ?? null)}
          className="block text-sm file:mr-3 file:px-4 file:py-2 file:rounded-lg file:border-0 file:bg-brand-600 file:text-white file:cursor-pointer" />
        {previewMutation.isPending && <p className="text-sm text-gray-500 mt-3 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" />Reading the report…</p>}
      </div>

      {result && (
        <div className="bg-green-50 border border-green-200 rounded-xl p-5 text-sm text-green-800 space-y-1">
          <p className="font-semibold flex items-center gap-2"><CheckCircle2 className="w-4 h-4" />Imported report for {fmt(result.reportDate)}</p>
          <p>
            {result.created} created · {result.linkedByDates} matched to existing · {result.updated} updated · {result.roomsChanged} room{result.roomsChanged === 1 ? '' : 's'} changed ·{' '}
            {result.turnoversLinked} same-day stayovers linked{result.turnoversUnanswered > 0 ? ` (${result.turnoversUnanswered} unanswered, treated as check-outs)` : ''} · {result.closed} checked out · {result.cancelled} cancelled · {result.roomStatusesFixed} room status{result.roomStatusesFixed === 1 ? '' : 'es'} corrected
            {result.notImported > 0 ? ` · ${result.notImported} skipped (no room chosen)` : ''}
          </p>
          <p>The Weekly Plan and “Create today’s jobs” now use these stays.</p>
        </div>
      )}

      {preview && (
        <>
          {preview.warnings.length > 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-sm text-amber-800 space-y-1">
              {preview.warnings.map((w, i) => <p key={i} className="flex gap-2"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />{w}</p>)}
            </div>
          )}

          <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-center">
            {[
              [preview.kind === 'GUEST_LIST' ? 'Guest list' : 'In House Summary', fmt(preview.reportDate)],
              ['Stays in report', preview.totals.rows],
              ['Already in HotelOS', preview.totals.matched + preview.totals.linkedByDates],
              ['Need a room', preview.totals.needRoom],
              ['Cancelled (ignored)', preview.totals.cancelled],
            ].map(([label, n]) => (
              <div key={label as string} className="bg-white border border-gray-200 rounded-xl py-3">
                <p className="text-xl font-bold text-gray-900">{n}</p>
                <p className="text-xs text-gray-500">{label}</p>
              </div>
            ))}
          </div>

          <section className="bg-white border border-gray-200 rounded-xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
              <h2 className="font-semibold text-gray-900">Rooms</h2>
              <label className="text-sm text-gray-600 flex items-center gap-2">
                <input type="checkbox" checked={onlyAttention} onChange={e => setOnlyAttention(e.target.checked)} />Only new stays and changes
              </label>
            </div>
            <p className="text-xs text-gray-500 mb-3">Rooms come from the report. Change any room with the drop-down; stays with no room are left out of the import until you choose one.</p>
            <div className="divide-y divide-gray-100">
              {visibleStays.map(s => {
                const current = room[s.confirmNumber] ?? '';
                const edited = !!current && current !== s.autoRoomId;
                const stage = s.stage ? STAGE_LABEL[s.stage] : null;
                return (
                  <div key={s.confirmNumber} className="py-2 flex flex-wrap items-center gap-3 text-sm">
                    <span className="w-36 font-medium text-gray-900">{s.displayName}</span>
                    <span className="text-gray-500 w-36">{fmt(s.arrive)} → {fmt(s.depart)} ({s.nights}n)</span>
                    <span className="text-xs px-2 py-0.5 rounded bg-gray-100 text-gray-600">{s.roomType}</span>
                    {stage && <span className={cn('text-xs px-2 py-0.5 rounded', stage.cls)}>{stage.text}</span>}
                    <RoomSelect rooms={preview.rooms} type={s.roomType} value={current} disabled={!!s.conflict}
                      onChange={id => setRoom(r => ({ ...r, [s.confirmNumber]: id }))} invalid={clashingRoom(s)} />
                    {!current && <span className="text-xs text-amber-700">needs a room{s.candidates.length ? ` · ${s.candidates.length} suggested` : ''}</span>}
                    {edited && <span className="text-xs text-blue-700 flex items-center gap-1"><Pencil className="w-3 h-3" />changed by you</span>}
                    {!edited && s.previousRoomNumber && <span className="text-xs text-blue-700">moves from room {s.previousRoomNumber}</span>}
                    {!edited && s.source === 'TURNOVER' && <span className="text-xs text-blue-700">same guest? keeps room</span>}
                    {!current && s.returningRoomNumber && <span className="text-xs text-blue-700">stayed in room {s.returningRoomNumber} before</span>}
                    {!edited && s.state === 'NEW' && s.source === 'REPORT' && <span className="text-xs text-gray-400">new</span>}
                    {s.conflict && <span className="text-xs text-amber-700">{s.conflict}</span>}
                    {clashingRoom(s) && <span className="text-xs text-red-600">room used by another stay on these dates</span>}
                  </div>
                );
              })}
              {visibleStays.length === 0 && <p className="py-4 text-sm text-gray-500">Nothing to show.</p>}
            </div>
          </section>

          {preview.turnovers.length > 0 && (
            <section className="bg-white border border-gray-200 rounded-xl p-5">
              <h2 className="font-semibold text-gray-900">Same guest, or a new reservation?</h2>
              <p className="text-xs text-gray-500 mb-3">
                One stay ends the day another begins. &ldquo;Same guest&rdquo; in the same room means stayover service instead of a check-out clean. Unanswered counts as a check-out.
              </p>
              {preview.turnovers.map(t => {
                const moved = t.sameRoom === false;
                const answer = verified[t.arrivingConfirm] ? 'SAME' : separate[t.arrivingConfirm] ? 'DIFFERENT' : null;
                const set = (v: 'SAME' | 'DIFFERENT' | null) => {
                  setVerified(x => ({ ...x, [t.arrivingConfirm]: v === 'SAME' }));
                  setSeparate(x => ({ ...x, [t.arrivingConfirm]: v === 'DIFFERENT' }));
                };
                return (
                  <div key={t.arrivingConfirm} className="py-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm">
                    <span className="font-medium w-32">{t.displayName}</span>
                    <span className="text-gray-500">{fmt(t.date)}</span>
                    {moved ? (
                      <span className="text-blue-700">Changed rooms {t.roomNumber} → {t.arrivingRoomNumber}: room {t.roomNumber} gets a check-out clean, room {t.arrivingRoomNumber} is a new arrival, not a stayover.</span>
                    ) : (
                      <>
                        <span className="text-gray-500">{t.roomNumber ? `room ${t.roomNumber}` : ''}</span>
                        <span className={cn('text-[11px] px-2 py-0.5 rounded-full', t.level === 'POSSIBLE' ? 'bg-gray-100 text-gray-600' : 'bg-amber-50 text-amber-700')}>{t.level === 'STRONG' ? 'Strong match' : t.level === 'LIKELY' ? 'Likely match' : 'Possible'}</span>
                        <span className="text-xs text-gray-500 flex-1 min-w-[8rem]">{t.reasons.join(' · ')}{t.priorDecision ? ` · you answered before: ${t.priorDecision === 'SAME' ? 'same guest' : 'new reservation'}` : ''}</span>
                        <span className="flex items-center gap-2">
                          <button onClick={() => set(answer === 'SAME' && !t.priorDecision ? null : 'SAME')}
                            className={cn('px-3 py-1 rounded-lg border text-xs font-medium', answer === 'SAME' ? 'bg-green-600 border-green-600 text-white' : 'border-gray-300 text-gray-700 hover:bg-gray-50')}>Same guest, carrying on</button>
                          <button onClick={() => set(answer === 'DIFFERENT' && !t.priorDecision ? null : 'DIFFERENT')}
                            className={cn('px-3 py-1 rounded-lg border text-xs font-medium', answer === 'DIFFERENT' ? 'bg-gray-700 border-gray-700 text-white' : 'border-gray-300 text-gray-700 hover:bg-gray-50')}>New reservation, real check-out</button>
                        </span>
                      </>
                    )}
                  </div>
                );
              })}
            </section>
          )}

          {preview.roomStatusFixes.length > 0 && (
            <section className="bg-white border border-gray-200 rounded-xl p-5">
              <h2 className="font-semibold text-gray-900">Room status corrections</h2>
              <p className="text-xs text-gray-500 mb-3">These rooms show a status that contradicts the report (for example dirty/vacant while a guest is checked in). They will be corrected when you import. Out of service, do-not-disturb and rooms being cleaned are never changed.</p>
              <div className="flex flex-wrap gap-2">
                {preview.roomStatusFixes.map(f => (
                  <span key={f.roomId} className="text-xs px-2 py-1 rounded bg-gray-100 text-gray-700">
                    Room {f.roomNumber}: {STATUS_TEXT[f.from] ?? f.from} → {STATUS_TEXT[f.to] ?? f.to}
                  </span>
                ))}
              </div>
            </section>
          )}

          {preview.cancelledActive.length > 0 && (
            <section className="bg-white border border-gray-200 rounded-xl p-5">
              <h2 className="font-semibold text-gray-900">Cancelled in the report but still active here</h2>
              <p className="text-xs text-gray-500 mb-3">The report lists these confirmation numbers as cancelled. Ticked reservations will be cancelled so they stop appearing in the plan.</p>
              {preview.cancelledActive.map(a => (
                <label key={a.reservationId} className="py-1.5 flex items-center gap-3 text-sm">
                  <input type="checkbox" checked={!!cancel[a.reservationId]} onChange={e => setCancel(c => ({ ...c, [a.reservationId]: e.target.checked }))} />
                  <span className="w-16 font-medium">Room {a.roomNumber}</span>
                  <span className="text-gray-500">{fmt(a.checkIn)} → {fmt(a.checkOut)}</span>
                </label>
              ))}
            </section>
          )}

          {preview.absent.length > 0 && (
            <section className="bg-white border border-gray-200 rounded-xl p-5">
              <h2 className="font-semibold text-gray-900">In HotelOS but not in the report</h2>
              <p className="text-xs text-gray-500 mb-3">Ticked reservations will be marked checked out (or cancelled if the guest never arrived). Ones in a room the report gives to someone else are ticked for you because both cannot be true. Leave the rest unticked if unsure.</p>
              {preview.absent.map(a => (
                <label key={a.reservationId} className="py-1.5 flex flex-wrap items-center gap-3 text-sm">
                  <input type="checkbox" checked={!!close[a.reservationId]} disabled={a.probablyPendingRow}
                    onChange={e => setClose(c => ({ ...c, [a.reservationId]: e.target.checked }))} />
                  <span className="w-16 font-medium">Room {a.roomNumber}</span>
                  <span className="text-gray-500">{fmt(a.checkIn)} → {fmt(a.checkOut)}</span>
                  <span className="text-xs text-gray-400">{a.status === 'CHECKED_IN' ? 'checked in' : 'not arrived'}</span>
                  {a.conflictsWithReport && <span className="text-xs text-red-600">room is taken by a stay in the report</span>}
                  {a.probablyPendingRow && <span className="text-xs text-amber-700">probably a stay above</span>}
                </label>
              ))}
            </section>
          )}

          <div className="flex flex-wrap items-center gap-4">
            <button onClick={() => commitMutation.mutate()} disabled={commitMutation.isPending || anyClash}
              className="px-5 py-2.5 rounded-lg bg-brand-600 text-white font-medium disabled:opacity-50 flex items-center gap-2">
              {commitMutation.isPending && <Loader2 className="w-4 h-4 animate-spin" />}Import report for {fmt(preview.reportDate)}
            </button>
            {unassigned > 0 && <p className="text-sm text-amber-700">{unassigned} stay{unassigned === 1 ? '' : 's'} without a room will not be imported and will be missing from the plan.</p>}
            {anyClash && <p className="text-sm text-red-600">Two stays share a room on the same dates. Fix the highlighted rows.</p>}
          </div>
        </>
      )}

      <section className="bg-white border border-gray-200 rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
          <h2 className="font-semibold text-gray-900">Edit assigned rooms</h2>
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search room or guest"
            className="border border-gray-300 rounded-lg px-3 py-1.5 text-sm w-52" />
        </div>
        <p className="text-xs text-gray-500 mb-3">Current and upcoming stays already in HotelOS. Pick a different room and press Save to move a stay. A room that already has a stay on the same dates is refused.</p>
        {stays.isLoading && <p className="text-sm text-gray-500 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" />Loading…</p>}
        {stays.isError && <p className="text-sm text-red-600">{errMessage(stays.error)}</p>}
        <div className="divide-y divide-gray-100 max-h-[28rem] overflow-y-auto">
          {visibleCurrent.map(s => {
            const value = edits[s.id] ?? s.roomId;
            const dirty = value !== s.roomId;
            return (
              <div key={s.id} className="py-2 flex flex-wrap items-center gap-3 text-sm">
                <span className="w-36 font-medium text-gray-900">{s.displayName || 'Guest'}</span>
                <span className="text-gray-500 w-36">{fmt(s.checkIn)} → {fmt(s.checkOut)}</span>
                <span className="text-xs text-gray-400 w-20">{s.status === 'CHECKED_IN' ? 'in house' : 'arriving'}</span>
                <RoomSelect rooms={stays.data?.rooms ?? []} type={s.typeCode} value={value} onChange={id => setEdits(e => ({ ...e, [s.id]: id }))} />
                <button disabled={!dirty || !value || moveMutation.isPending} onClick={() => moveMutation.mutate({ id: s.id, roomId: value })}
                  className="px-3 py-1 rounded-lg bg-brand-600 text-white text-xs disabled:opacity-40">Save</button>
                {dirty && <button onClick={() => setEdits(e => { const n = { ...e }; delete n[s.id]; return n; })} className="text-xs text-gray-500 underline">Undo</button>}
              </div>
            );
          })}
          {stays.data && visibleCurrent.length === 0 && <p className="py-4 text-sm text-gray-500">No stays found.</p>}
        </div>
      </section>

      {propertyId && <GuestHistory propertyId={propertyId} />}
    </div>
  );
}
