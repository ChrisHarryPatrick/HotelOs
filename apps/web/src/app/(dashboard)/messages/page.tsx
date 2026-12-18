'use client';
import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Megaphone, MessageSquare } from 'lucide-react';
import { toast } from 'sonner';
import { api, errorMessage } from '@/lib/api';
import { useAuthStore } from '@/store/auth';
import { Contact, Message, messageForm, preview, useContacts } from '@/lib/messages';
import { Composer, Conversation } from '@/components/messages/Conversation';
import { Empty, ErrorBox, Loading } from '@/components/ui/states';
import { cn } from '@/lib/utils';

const TEAM = { HOUSEKEEPING: 'Housekeeping', MAINTENANCE: 'Maintenance' } as const;
const EVERYONE = 'everyone';

function Messages() {
  const pid = useAuthStore(s => s.user?.propertyId);
  const router = useRouter();
  const open = useSearchParams().get('with');
  const contacts = useContacts();
  const people = contacts.data?.people ?? [];
  const select = (id: string | null) => router.replace(id ? `/messages?with=${id}` : '/messages', { scroll: false });

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Messages</h1>
          <p className="mt-0.5 text-sm text-slate-500">Talk to housekeepers and maintenance. Everyone sees only their own conversation.</p>
        </div>
        {people.length > 0 && <button onClick={() => select(EVERYONE)} className="btn btn-secondary"><Megaphone className="h-4 w-4" /> Message a whole team</button>}
      </header>

      {contacts.isError && <ErrorBox message={errorMessage(contacts.error, 'Messages could not load.')} onRetry={() => contacts.refetch()} />}
      {contacts.isLoading ? <Loading rows={4} /> : contacts.data && people.length === 0 ? (
        <Empty icon={<MessageSquare className="h-6 w-6" />} title="Nobody to message yet" hint="Create a login for a housekeeper or technician on the Employees page." />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
          <ul className={cn('card divide-y divide-line self-start overflow-hidden', open && 'hidden lg:block')}>
            {people.map(p => (
              <li key={p.employeeId}>
                <button onClick={() => select(p.employeeId)} aria-current={open === p.employeeId ? 'true' : undefined}
                  className={cn('flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-slate-50', open === p.employeeId && 'bg-slate-100')}>
                  <span className="min-w-0 flex-1">
                    <span className={cn('block truncate text-sm', p.unread ? 'font-bold' : 'font-semibold')}>{p.name}</span>
                    <span className={cn('block truncate text-xs', p.unread ? 'text-slate-900' : 'text-slate-500')}>
                      {p.last ? `${p.last.fromStaff ? '' : 'You: '}${preview(p.last)}` : TEAM[p.team]}
                    </span>
                  </span>
                  {p.unread > 0 && <span aria-label={`${p.unread} unread`} className="num min-w-[1.25rem] rounded bg-brand-600 px-1 text-center text-[11px] font-semibold leading-[18px] text-white">{p.unread}</span>}
                </button>
              </li>
            ))}
          </ul>

          <section className={cn('card flex min-h-[24rem] flex-col', !open && 'hidden lg:flex')}>
            {open === EVERYONE ? <Broadcast pid={pid!} people={people} onBack={() => select(null)} />
              : open ? <Thread key={open} pid={pid!} employeeId={open} onBack={() => select(null)} />
              : <div className="m-auto p-8 text-sm text-slate-500">Choose a person to read or write to them.</div>}
          </section>
        </div>
      )}
    </div>
  );
}

function Back({ onBack }: { onBack: () => void }) {
  return <button onClick={onBack} aria-label="Back to the list" className="-ml-1 rounded p-1 text-slate-500 hover:bg-slate-100 lg:hidden"><ArrowLeft className="h-5 w-5" /></button>;
}

function Thread({ pid, employeeId, onBack }: { pid: string; employeeId: string; onBack: () => void }) {
  const qc = useQueryClient();
  const thread = useQuery<{ person: Contact; messages: Message[] }>({
    queryKey: ['message-thread', pid, employeeId],
    queryFn: () => api.get(`/properties/${pid}/messages/${employeeId}`).then(r => r.data),
    refetchInterval: 5_000,
    retry: 1,
  });
  const unread = (thread.data?.messages ?? []).filter(m => m.fromStaff && !m.readAt).map(m => m.id).join(',');

  useEffect(() => {
    if (!unread) return;
    const mark = () => {
      if (document.visibilityState !== 'visible') return;
      api.post(`/properties/${pid}/messages/${employeeId}/read`, { ids: unread.split(',') })
        .then(() => { qc.invalidateQueries({ queryKey: ['messages'] }); qc.invalidateQueries({ queryKey: ['message-thread'] }); })
        .catch(() => { });
    };
    mark();
    document.addEventListener('visibilitychange', mark);
    return () => document.removeEventListener('visibilitychange', mark);
  }, [unread, pid, employeeId, qc]);

  async function send(body: string, important: boolean, photos: File[]) {
    try {
      const url = `/properties/${pid}/messages/${employeeId}`;
      if (photos.length) await api.post(url, messageForm({ body, important }, photos), { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120_000 });
      else await api.post(url, { body, important });
    } catch (e) {
      toast.error(`Not sent. ${errorMessage(e)}`);
      throw e;
    }
    await Promise.all([qc.invalidateQueries({ queryKey: ['message-thread', pid, employeeId] }), qc.invalidateQueries({ queryKey: ['messages'] })]);
  }

  if (thread.isLoading) return <div className="p-4"><Loading rows={3} /></div>;
  if (!thread.data) return <div className="space-y-3 p-4"><Back onBack={onBack} /><ErrorBox message={errorMessage(thread.error)} onRetry={() => thread.refetch()} /></div>;
  const { person, messages } = thread.data;

  return (
    <>
      <div className="flex items-center gap-2 border-b border-line px-4 py-3">
        <Back onBack={onBack} />
        <h2 className="text-sm font-bold">{person.name}</h2>
        <span className="text-xs text-slate-500">{TEAM[person.team]}</span>
      </div>
      <div className="max-h-[55vh] min-h-[14rem] flex-1 overflow-y-auto p-4">
        {messages.length ? <Conversation messages={messages} viewer="manager" imageUrl={id => `/properties/${pid}/messages/${employeeId}/images/${id}`} /> : <p className="py-10 text-center text-sm text-slate-500">No messages with {person.name} yet.</p>}
      </div>
      <div className="border-t border-line p-3"><Composer onSend={send} allowImportant placeholder={`Message ${person.name}`} /></div>
    </>
  );
}

function Broadcast({ pid, people, onBack }: { pid: string; people: Contact[]; onBack: () => void }) {
  const qc = useQueryClient();
  const teams = (Object.keys(TEAM) as (keyof typeof TEAM)[]).filter(t => people.some(p => p.team === t));
  const [audience, setAudience] = useState<string>(teams.length > 1 ? 'ALL' : teams[0]);
  const count = people.filter(p => audience === 'ALL' || p.team === audience).length;

  async function send(body: string, important: boolean, photos: File[]) {
    try {
      const url = `/properties/${pid}/messages`;
      const { data } = photos.length
        ? await api.post(url, messageForm({ audience, body, important }, photos), { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120_000 })
        : await api.post(url, { audience, body, important });
      toast.success(`Sent to ${data.sent} ${data.sent === 1 ? 'person' : 'people'}.`);
    } catch (e) {
      toast.error(`Not sent. ${errorMessage(e)}`);
      throw e;
    }
    await qc.invalidateQueries({ queryKey: ['messages'] });
    onBack();
  }

  return (
    <>
      <div className="flex items-center gap-2 border-b border-line px-4 py-3"><Back onBack={onBack} /><h2 className="text-sm font-bold">Message a whole team</h2></div>
      <div className="flex-1 space-y-3 p-4">
        <label className="block text-xs font-semibold text-slate-600">Send to
          <select value={audience} onChange={e => setAudience(e.target.value)} className="field mt-1 max-w-xs">
            {teams.length > 1 && <option value="ALL">Everyone</option>}
            {teams.map(t => <option key={t} value={t}>All {TEAM[t].toLowerCase()}</option>)}
          </select>
        </label>
        <p className="text-sm text-slate-500">Goes to <span className="num font-semibold text-slate-900">{count}</span> {count === 1 ? 'person' : 'people'}, each in their own conversation. Their replies come back to you one by one.</p>
      </div>
      <div className="border-t border-line p-3"><Composer onSend={send} allowImportant placeholder="Message the team" /></div>
    </>
  );
}

export default function MessagesPage() {
  return <Suspense fallback={<Loading rows={4} />}><Messages /></Suspense>;
}
