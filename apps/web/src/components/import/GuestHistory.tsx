'use client';
import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { History, Loader2, UserCheck, Users } from 'lucide-react';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

type Summary = { stays: number; firstArrival: string | null; lastDeparture: string | null; returningMembers: number; backToBackPairs: number; unanswered: number };
type Pair = {
  departingConfirm: string; arrivingConfirm: string; roomNumber: string; date: string; departingName: string; arrivingName: string;
  level: 'STRONG' | 'LIKELY' | 'POSSIBLE'; confidence: number; reasons: string[]; decision: 'SAME' | 'DIFFERENT' | null;
};
type HistPreview = { stays: number; cancelledIgnored: number; alreadyKnown: number; newStays: number; firstArrival: string | null; lastDeparture: string | null; withoutRoom: number; warnings: string[] };

const LEVEL: Record<Pair['level'], { text: string; cls: string }> = {
  STRONG: { text: 'Strong match', cls: 'bg-amber-100 text-amber-800' },
  LIKELY: { text: 'Likely match', cls: 'bg-amber-50 text-amber-700' },
  POSSIBLE: { text: 'Possible', cls: 'bg-gray-100 text-gray-600' },
};

function fmt(d: string | null) {
  if (!d) return '';
  const [y, m, day] = d.split('-').map(Number);
  return new Date(y, m - 1, day).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}
const errMessage = (e: any) => {
  const m = e?.response?.data?.message;
  return Array.isArray(m) ? m.join(', ') : m || e?.message || 'Something went wrong';
};

// Past guest lists, kept as history, and the "same guest or a new one?" questions they raise. Managers only.
export function GuestHistory({ propertyId }: { propertyId: string }) {
  const url = `/properties/${propertyId}/reservations/history`;
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<HistPreview | null>(null);
  const [showAnswered, setShowAnswered] = useState(false);

  const summary = useQuery({ queryKey: ['history-summary', propertyId], queryFn: async () => (await api.get(`${url}/summary`)).data as Summary });
  const pairs = useQuery({ queryKey: ['history-pairs', propertyId, showAnswered], queryFn: async () => (await api.get(`${url}/pairs`, { params: { open: showAnswered ? 'false' : 'true' } })).data as Pair[] });

  const pdfForm = (pdf: File) => { const fd = new FormData(); fd.append('file', pdf); return fd; };
  const multipart = { headers: { 'Content-Type': 'multipart/form-data' } };

  const previewMut = useMutation({
    mutationFn: async (f: File) => (await api.post(`${url}/preview`, pdfForm(f), multipart)).data as HistPreview,
    onSuccess: setPreview,
    onError: e => { setPreview(null); toast.error(errMessage(e)); },
  });
  const commitMut = useMutation({
    mutationFn: async () => (await api.post(`${url}/commit`, pdfForm(file!), multipart)).data as { added: number; alreadyKnown: number; cancelledIgnored: number },
    onSuccess: saved => {
      toast.success(`${saved.added} stays added to the history`);
      setFile(null); setPreview(null);
      if (fileRef.current) fileRef.current.value = '';
      qc.invalidateQueries({ queryKey: ['history-summary'] });
      qc.invalidateQueries({ queryKey: ['history-pairs'] });
    },
    onError: e => toast.error(errMessage(e)),
  });
  const decideMut = useMutation({
    mutationFn: async (v: { p: Pair; decision: 'SAME' | 'DIFFERENT' }) =>
      (await api.put(`${url}/decision`, { departingConfirm: v.p.departingConfirm, arrivingConfirm: v.p.arrivingConfirm, decision: v.decision })).data,
    onSuccess: (_, v) => {
      toast.success(v.decision === 'SAME' ? 'Marked as the same guest' : 'Marked as a different guest');
      qc.invalidateQueries({ queryKey: ['history-summary'] });
      qc.invalidateQueries({ queryKey: ['history-pairs'] });
    },
    onError: e => toast.error(errMessage(e)),
  });

  const totals = summary.data;
  return (
    <section className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
      <div>
        <h2 className="font-semibold text-gray-900 flex items-center gap-2"><History className="w-5 h-5 text-brand-600" />Guest history</h2>
        <p className="text-xs text-gray-500 mt-1">
          Older Standard Guest Lists, used to spot repeat guests and suggest their room. Cancelled reservations are left out. Today&apos;s rooms and jobs don&apos;t change.
        </p>
      </div>

      {totals && totals.stays > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
          <div className="rounded-lg bg-gray-50 p-3"><p className="text-xs text-gray-500">Stays kept</p><p className="text-lg font-semibold">{totals.stays}</p><p className="text-[11px] text-gray-500">{fmt(totals.firstArrival)} – {fmt(totals.lastDeparture)}</p></div>
          <div className="rounded-lg bg-gray-50 p-3"><p className="text-xs text-gray-500">Returning Rewards members</p><p className="text-lg font-semibold">{totals.returningMembers}</p></div>
          <div className="rounded-lg bg-gray-50 p-3"><p className="text-xs text-gray-500">Same-room hand-overs</p><p className="text-lg font-semibold">{totals.backToBackPairs}</p></div>
          <div className={cn('rounded-lg p-3', totals.unanswered ? 'bg-amber-50' : 'bg-green-50')}><p className="text-xs text-gray-500">Waiting for your answer</p><p className="text-lg font-semibold">{totals.unanswered}</p></div>
        </div>
      )}

      <div>
        <input ref={fileRef} type="file" accept="application/pdf,.pdf"
          onChange={e => { const f = e.target.files?.[0] ?? null; setFile(f); setPreview(null); if (f) previewMut.mutate(f); }}
          className="block text-sm file:mr-3 file:px-4 file:py-2 file:rounded-lg file:border-0 file:bg-gray-800 file:text-white file:cursor-pointer" />
        {previewMut.isPending && <p className="text-sm text-gray-500 mt-3 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" />Reading the report…</p>}
        {preview && (
          <div className="mt-3 rounded-lg border border-gray-200 p-3 text-sm space-y-2">
            <p><b>{preview.stays}</b> stays from {fmt(preview.firstArrival)} to {fmt(preview.lastDeparture)} · <b>{preview.newStays}</b> new to the history · {preview.alreadyKnown} already kept · {preview.cancelledIgnored} cancelled ignored{preview.withoutRoom ? ` · ${preview.withoutRoom} without a room number` : ''}</p>
            {preview.warnings.map((w, i) => <p key={i} className="text-xs text-amber-700">{w}</p>)}
            <button onClick={() => commitMut.mutate()} disabled={commitMut.isPending || preview.newStays === 0}
              className="px-4 py-2 rounded-lg bg-brand-600 text-white text-sm font-medium disabled:opacity-50">
              {commitMut.isPending ? 'Saving…' : preview.newStays === 0 ? 'Nothing new to add' : `Add ${preview.newStays} stays to the history`}
            </button>
          </div>
        )}
      </div>

      <div>
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-sm font-semibold text-gray-900 flex items-center gap-2"><Users className="w-4 h-4" />Same guest or a new reservation?</h3>
          <label className="text-xs text-gray-600 flex items-center gap-1.5"><input type="checkbox" checked={showAnswered} onChange={e => setShowAnswered(e.target.checked)} />Show answered too</label>
        </div>
        <p className="text-xs text-gray-500 mb-2">
          Same room, and one stay starts the day the other ends. &ldquo;Same guest&rdquo; means no check-out clean. Unanswered counts as a check-out.
        </p>
        {pairs.isLoading && <p className="text-sm text-gray-500">Loading…</p>}
        {pairs.data && pairs.data.length === 0 && <p className="text-sm text-gray-500 py-2">{totals && totals.stays > 0 ? 'No open questions.' : 'Upload a guest list to build the history.'}</p>}
        <div className="divide-y divide-gray-100">
          {(pairs.data ?? []).map(p => (
            <div key={`${p.departingConfirm}|${p.arrivingConfirm}`} className="py-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm">
              <span className="font-semibold w-14">Rm {p.roomNumber}</span>
              <span className="text-gray-500 w-24">{fmt(p.date)}</span>
              <span className="min-w-[10rem]">{p.departingName} <span className="text-gray-400">→</span> {p.arrivingName}</span>
              <span className={cn('text-[11px] px-2 py-0.5 rounded-full', LEVEL[p.level].cls)}>{LEVEL[p.level].text}</span>
              <span className="text-xs text-gray-500 flex-1 min-w-[10rem]">{p.reasons.join(' · ')}</span>
              <span className="flex items-center gap-2">
                <button disabled={decideMut.isPending} onClick={() => decideMut.mutate({ p, decision: 'SAME' })}
                  className={cn('px-3 py-1 rounded-lg border text-xs font-medium', p.decision === 'SAME' ? 'bg-green-600 border-green-600 text-white' : 'border-gray-300 text-gray-700 hover:bg-gray-50')}>
                  <UserCheck className="w-3.5 h-3.5 inline mr-1" />Same guest
                </button>
                <button disabled={decideMut.isPending} onClick={() => decideMut.mutate({ p, decision: 'DIFFERENT' })}
                  className={cn('px-3 py-1 rounded-lg border text-xs font-medium', p.decision === 'DIFFERENT' ? 'bg-gray-700 border-gray-700 text-white' : 'border-gray-300 text-gray-700 hover:bg-gray-50')}>
                  New reservation
                </button>
              </span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
