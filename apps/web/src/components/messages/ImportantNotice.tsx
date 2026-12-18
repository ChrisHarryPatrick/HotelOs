'use client';
import { useEffect } from 'react';
import Link from 'next/link';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import { api, errorMessage } from '@/lib/api';
import { useAuthStore } from '@/store/auth';
import { useMyMessages } from '@/lib/messages';
import { AuthImage } from '@/components/staff/AuthImage';

// Important messages from a manager, kept at the top of every staff screen until the person says they have them.
export function ImportantNotice() {
  const pid = useAuthStore(s => s.user?.propertyId);
  const qc = useQueryClient();
  const { data } = useMyMessages();
  const waiting = (data?.messages ?? []).filter(m => !m.fromStaff && m.important && !m.readAt);
  const newest = waiting.at(-1)?.id;

  useEffect(() => { if (newest) navigator.vibrate?.([200, 100, 200]); }, [newest]);

  async function gotIt(id: string) {
    try {
      await api.post(`/properties/${pid}/my/messages/read`, { ids: [id] });
      await qc.invalidateQueries({ queryKey: ['my-messages'] });
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  return (
    <>
      {waiting.map(m => (
        <div key={m.id} role="alert" className="rounded-xl border-2 border-red-500 bg-red-50 p-3">
          <div className="flex gap-2">
            <AlertTriangle className="mt-0.5 h-5 w-5 flex-shrink-0 text-red-600" />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold uppercase tracking-wider text-red-700">Important from {m.senderName}</p>
              {m.body && <p className="whitespace-pre-wrap break-words text-sm font-semibold text-slate-900">{m.body}</p>}
              {m.images.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {m.images.map((img, i) => <AuthImage key={img.id} url={`/properties/${pid}/my/messages/images/${img.id}`} alt={`Picture ${i + 1}`} zoomable className="h-20 w-20 rounded-lg object-cover" />)}
                </div>
              )}
            </div>
          </div>
          <div className="mt-2 flex justify-end gap-2">
            <Link href="/my-messages" className="btn btn-secondary">Reply</Link>
            <button onClick={() => gotIt(m.id)} className="btn btn-primary">Got it</button>
          </div>
        </div>
      ))}
    </>
  );
}
