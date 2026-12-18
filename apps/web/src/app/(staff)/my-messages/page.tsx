'use client';
import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api, errorMessage } from '@/lib/api';
import { useAuthStore } from '@/store/auth';
import { pendingMessage, useMyMessages } from '@/lib/messages';
import { submit, useOutbox } from '@/lib/outbox';
import { Composer, Conversation } from '@/components/messages/Conversation';
import { ErrorBox, Loading } from '@/components/ui/states';

export default function MyMessagesPage() {
  const pid = useAuthStore(s => s.user?.propertyId);
  const qc = useQueryClient();
  const mine = useMyMessages();
  const pending = useOutbox().filter(i => i.effect.target === 'message' && !i.error).map(pendingMessage);
  const messages = mine.data?.messages ?? [];
  const unread = messages.filter(m => !m.fromStaff && !m.readAt).map(m => m.id).join(',');

  useEffect(() => {
    if (!unread) return;
    const mark = () => {
      if (document.visibilityState !== 'visible') return;
      api.post(`/properties/${pid}/my/messages/read`, { ids: unread.split(',') })
        .then(() => qc.invalidateQueries({ queryKey: ['my-messages'] }))
        .catch(() => { });
    };
    mark();
    document.addEventListener('visibilitychange', mark);
    return () => document.removeEventListener('visibilitychange', mark);
  }, [unread, pid, qc]);

  async function send(body: string, _important: boolean, photos: File[]) {
    try {
      const url = `/properties/${pid}/my/messages`;
      const effect = { target: 'message', id: '', kind: 'send' } as const;
      // Saved on the phone first, pictures included, so a lost connection never loses them
      if (photos.length) await submit({ label: 'Message to your manager', method: 'post', url, effect, form: [{ name: 'body', value: body }, ...photos.map(f => ({ name: 'photos', value: f as Blob, filename: f.name }))] });
      else await submit({ label: 'Message to your manager', method: 'post', url, json: { body }, effect });
    } catch (e) {
      toast.error(`Not sent. ${errorMessage(e)}`);
      throw e;
    }
    await qc.invalidateQueries({ queryKey: ['my-messages'] });
  }

  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">Messages with your manager</h1>
      {mine.isError && !mine.data && <ErrorBox message={errorMessage(mine.error, 'Messages could not load.')} onRetry={() => mine.refetch()} />}
      {mine.isLoading ? <Loading rows={3} />
        : messages.length || pending.length ? <Conversation messages={messages} viewer="staff" pending={pending} imageUrl={id => `/properties/${pid}/my/messages/images/${id}`} />
        : mine.data && <p className="py-8 text-center text-sm text-slate-500">No messages yet. Write below if you need something.</p>}
      <div className="sticky bottom-[calc(3.75rem+env(safe-area-inset-bottom))] -mx-4 border-t border-line bg-canvas px-4 py-2">
        <Composer onSend={send} placeholder="Message your manager" />
      </div>
    </div>
  );
}
