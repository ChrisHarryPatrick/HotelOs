'use client';
import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ChevronLeft } from 'lucide-react';
import Link from 'next/link';
import { api, errorMessage } from '@/lib/api';
import { FormPart, submit } from '@/lib/outbox';
import { useAuthStore } from '@/store/auth';
import { PhotoPicker } from '@/components/staff/PhotoPicker';
import { cn } from '@/lib/utils';

const PRIORITIES = [['LOW', 'Can wait'], ['NORMAL', 'Normal'], ['HIGH', 'Soon'], ['URGENT', 'Urgent']] as const;

export interface ProblemFormProps {
  base: string;
  postPath: string;
  backHref: string;
  heading: string;
  submitText: string;
  successText: string;
  invalidate: string[];
  // technicians can leave the order for a manager instead of taking it themselves
  offerAssignChoice?: boolean;
  room?: { id: string; number: string };
  onClose?: () => void;
}

export function ProblemForm({ base, postPath, backHref, heading, submitText, successText, invalidate, offerAssignChoice, room, onClose }: ProblemFormProps) {
  const router = useRouter();
  const params = useSearchParams();
  const qc = useQueryClient();
  const propertyId = useAuthStore(s => s.user?.propertyId);
  const [assignToMe, setAssignToMe] = useState(true);

  const [where, setWhere] = useState<'room' | 'area'>('room');
  const [roomId, setRoomId] = useState(room?.id ?? params.get('roomId') ?? '');
  const [guestDamage, setGuestDamage] = useState(false);
  const [areaId, setAreaId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState('NORMAL');
  const [blocksRoom, setBlocksRoom] = useState(false);
  const [photos, setPhotos] = useState<File[]>([]);

  const loc = useQuery({ queryKey: ['staff-locations', base], queryFn: () => api.get(`${base}/locations`).then(r => r.data), enabled: !!propertyId && !room, staleTime: 5 * 60_000 });

  const done = () => (onClose ? onClose() : router.replace(backHref));
  const send = useMutation({
    mutationFn: () => {
      const form: FormPart[] = [
        { name: 'title', value: title.trim() },
        { name: 'description', value: description.trim() },
        { name: 'priority', value: priority },
        { name: 'affectsRoomStatus', value: String(where === 'room' && blocksRoom) },
        { name: 'isGuestDamage', value: String(guestDamage) },
        where === 'room' ? { name: 'roomId', value: roomId } : { name: 'areaId', value: areaId },
        ...(offerAssignChoice ? [{ name: 'assignToMe', value: String(assignToMe) }] : []),
        ...photos.map(f => ({ name: 'photos', value: f as Blob, filename: f.name })),
      ];
      const place = room ? `room ${room.number}` : loc.data?.rooms.find((r: any) => r.id === roomId)?.number ? `room ${loc.data.rooms.find((r: any) => r.id === roomId).number}` : 'a problem';
      return submit({ label: `${guestDamage ? 'Guest damage' : 'Report'}: ${place}`, method: 'post', url: `${base}${postPath}`, form, effect: { target: 'report', id: '', kind: 'report' } });
    },
    onSuccess: ({ sent }) => {
      if (sent) toast.success(successText); else toast.info('Saved on this phone. It will be sent when you are back on the wifi.');
      invalidate.forEach(k => qc.invalidateQueries({ queryKey: [k] }));
      // moving to another page needs the connection, so stay here when the report is still waiting
      if (sent || onClose) done(); else { setTitle(''); setDescription(''); setPhotos([]); }
    },
    onError: e => toast.error(errorMessage(e, 'Could not send the report.')),
  });

  const located = where === 'room' ? !!roomId : !!areaId;
  const valid = located && title.trim().length >= 3;
  const field = 'w-full rounded-lg border border-slate-200 bg-white p-3 text-base focus:outline-none focus:ring-2 focus:ring-brand-500';

  return (
    <form className="space-y-5" onSubmit={e => { e.preventDefault(); if (valid && !send.isPending) send.mutate(); }}>
      {onClose
        ? <button type="button" onClick={onClose} className="inline-flex items-center gap-1 text-sm text-slate-500"><ChevronLeft className="h-4 w-4" />Back</button>
        : <Link href={backHref} className="inline-flex items-center gap-1 text-sm text-slate-500"><ChevronLeft className="h-4 w-4" />Back</Link>}
      <h1 className="text-xl font-bold text-slate-900">{heading}</h1>

      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="What kind of problem">
        {([[false, 'Needs repair', 'Broken or not working'], [true, 'Damaged by guest', 'Kept separate for the manager']] as const).map(([v, text, hint]) => (
          <button type="button" key={String(v)} role="radio" aria-checked={guestDamage === v} onClick={() => setGuestDamage(v)}
            className={cn('rounded-xl border-2 p-3 text-left', guestDamage === v ? (v ? 'border-rose-600 bg-rose-50' : 'border-brand-600 bg-brand-50') : 'border-slate-200 bg-white')}>
            <span className={cn('block text-sm font-semibold', guestDamage === v && v ? 'text-rose-700' : 'text-slate-900')}>{text}</span>
            <span className="block text-xs text-slate-500">{hint}</span>
          </button>
        ))}
      </div>

      {room ? <p className="rounded-lg bg-white p-3 text-base font-semibold text-slate-900 ring-1 ring-slate-200">Room {room.number}</p> : (
      <div>
        <div className="mb-2 flex gap-2">
          {(['room', 'area'] as const).map(w => (
            <button type="button" key={w} onClick={() => setWhere(w)} className={cn('flex-1 rounded-lg py-2 text-sm font-medium', where === w ? 'bg-brand-600 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200')}>{w === 'room' ? 'In a room' : 'Public area'}</button>
          ))}
        </div>
        {where === 'room' ? (
          <select value={roomId} onChange={e => setRoomId(e.target.value)} className={field} aria-label="Room">
            <option value="">Choose the room…</option>
            {loc.data?.rooms.map((r: any) => <option key={r.id} value={r.id}>Room {r.number}{r.floor?.name ? ` (${r.floor.name})` : ''}</option>)}
          </select>
        ) : (
          <select value={areaId} onChange={e => setAreaId(e.target.value)} className={field} aria-label="Area">
            <option value="">Choose the area…</option>
            {loc.data?.areas.map((a: any) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        )}
        {loc.isError && <p className="mt-1 text-xs text-red-600">Could not load rooms. {errorMessage(loc.error, '')}</p>}
      </div>
      )}

      <div>
        <label className="mb-1 block text-sm font-medium text-slate-700">What is wrong?</label>
        <input value={title} onChange={e => setTitle(e.target.value)} maxLength={120} placeholder={guestDamage ? 'TV screen is cracked' : 'Bathroom sink is leaking'} className={field} />
      </div>
      <div>
        <label className="mb-1 block text-sm font-medium text-slate-700">Details</label>
        <textarea value={description} onChange={e => setDescription(e.target.value)} maxLength={2000} rows={4} placeholder="Where exactly, how bad, anything maintenance should bring…" className={field} />
      </div>

      <div>
        <label className="mb-1 block text-sm font-medium text-slate-700">How urgent?</label>
        <div className="grid grid-cols-4 gap-2">
          {PRIORITIES.map(([v, text]) => (
            <button type="button" key={v} onClick={() => setPriority(v)} className={cn('rounded-lg py-2 text-xs font-medium', priority === v ? (v === 'URGENT' ? 'bg-red-600 text-white' : 'bg-brand-600 text-white') : 'bg-white text-slate-600 ring-1 ring-slate-200')}>{text}</button>
          ))}
        </div>
      </div>

      {where === 'room' && (
        <label className="flex items-start gap-3 rounded-lg bg-white p-3 ring-1 ring-slate-200">
          <input type="checkbox" checked={blocksRoom} onChange={e => setBlocksRoom(e.target.checked)} className="mt-0.5 h-5 w-5" />
          <span className="text-sm text-slate-700">Guests cannot use this room until it is fixed<span className="block text-xs text-slate-400">Tells the manager the room may need to be taken out of service.</span></span>
        </label>
      )}

      {offerAssignChoice && (
        <div>
          <label className="mb-1 block text-sm font-medium text-slate-700">Who does this work?</label>
          <div className="grid grid-cols-2 gap-2">
            {([[true, 'I will do it'], [false, 'Manager assigns it']] as const).map(([v, text]) => (
              <button type="button" key={String(v)} onClick={() => setAssignToMe(v)} className={cn('rounded-lg py-2.5 text-sm font-medium', assignToMe === v ? 'bg-brand-600 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200')}>{text}</button>
            ))}
          </div>
        </div>
      )}

      <div>
        <label className="mb-2 block text-sm font-medium text-slate-700">Photos{guestDamage && <span className="ml-1 font-normal text-rose-700">(take one now, before anything is moved or cleaned)</span>}</label>
        <PhotoPicker files={photos} onChange={setPhotos} disabled={send.isPending} />
      </div>

      {!valid && (
        <p className="text-sm text-amber-700">
          {!located ? `Choose the ${where === 'room' ? 'room' : 'area'}.` : title.trim().length < 3 ? 'Write what is wrong (at least 3 letters).' : 'Add a few words of detail (at least 3 letters).'}
        </p>
      )}
      <button type="submit" disabled={!valid || send.isPending} className="w-full rounded-xl bg-brand-600 py-3.5 text-base font-semibold text-white disabled:opacity-50">{send.isPending ? 'Sending…' : submitText}</button>
    </form>
  );
}
