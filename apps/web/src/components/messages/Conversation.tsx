'use client';
import { useEffect, useRef, useState } from 'react';
import { Camera, Send, X } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { prepareImage } from '@/lib/image';
import type { Message } from '@/lib/messages';
import { AuthImage } from '@/components/staff/AuthImage';

const when = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
const MAX_PHOTOS = 5;

export interface PendingMessage { id: string; body: string; photos: number }

export function Conversation({ messages, viewer, imageUrl, pending = [] }: { messages: Message[]; viewer: 'manager' | 'staff'; imageUrl: (imageId: string) => string; pending?: PendingMessage[] }) {
  const end = useRef<HTMLDivElement>(null);
  const count = messages.length + pending.length;
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [count]);

  let lastDay = '';
  return (
    <ol className="space-y-2">
      {messages.map(m => {
        const mine = m.fromStaff === (viewer === 'staff');
        const d = day(m.createdAt);
        const newDay = d !== lastDay;
        lastDay = d;
        return (
          <li key={m.id}>
            {newDay && <div className="eyebrow py-2 text-center">{d}</div>}
            <div className={cn('flex flex-col', mine ? 'items-end' : 'items-start')}>
              <div className={cn('max-w-[85%] space-y-2 break-words rounded-xl px-3 py-2 text-sm',
                mine ? 'bg-slate-900 text-white' : 'border border-slate-200 bg-white text-slate-900',
                m.important && 'ring-2 ring-red-500 ring-offset-1')}>
                {m.important && <div className={cn('text-[11px] font-bold uppercase tracking-wider', mine ? 'text-red-300' : 'text-red-600')}>Important</div>}
                {m.body && <p className="whitespace-pre-wrap">{m.body}</p>}
                {m.images.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {m.images.map((img, i) => <AuthImage key={img.id} url={imageUrl(img.id)} alt={`Picture ${i + 1} from ${m.senderName}`} zoomable className="h-28 w-28 rounded-lg object-cover" />)}
                  </div>
                )}
              </div>
              <div className="mt-0.5 px-1 text-[11px] text-slate-400">
                {!mine && <>{m.senderName} · </>}<span className="num">{when(m.createdAt)}</span>
                {mine && <> · {m.readAt ? <>Read <span className="num">{when(m.readAt)}</span></> : 'Sent'}</>}
                {mine && viewer === 'manager' && <> · {m.senderName}</>}
              </div>
            </div>
          </li>
        );
      })}
      {pending.map(p => (
        <li key={p.id} className="flex flex-col items-end">
          <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-xl border border-dashed border-amber-400 bg-amber-50 px-3 py-2 text-sm text-slate-900">
            {p.body}{p.body && p.photos > 0 && <br />}{p.photos > 0 && <span className="text-slate-600">{p.photos === 1 ? '1 picture' : `${p.photos} pictures`}</span>}
          </div>
          <div className="mt-0.5 px-1 text-[11px] text-amber-700">Waiting to send</div>
        </li>
      ))}
      <div ref={end} />
    </ol>
  );
}

// Text box, picture button and Send button. Nothing is cleared until `onSend` succeeds, so nothing typed or chosen is lost.
export function Composer({ onSend, allowImportant, placeholder = 'Write a message' }: {
  onSend: (body: string, important: boolean, photos: File[]) => Promise<unknown>; allowImportant?: boolean; placeholder?: string;
}) {
  const [body, setBody] = useState('');
  const [important, setImportant] = useState(false);
  const [photos, setPhotos] = useState<File[]>([]);
  const [previews, setPreviews] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const urls = photos.map(f => URL.createObjectURL(f));
    setPreviews(urls);
    return () => urls.forEach(u => URL.revokeObjectURL(u));
  }, [photos]);

  async function add(list: FileList | null) {
    if (!list?.length) return;
    const room = MAX_PHOTOS - photos.length;
    if (list.length > room) toast.error(`You can send ${MAX_PHOTOS} pictures at a time.${room > 0 ? ` Only the first ${room} were added.` : ''}`);
    setPreparing(true);
    const added: File[] = [];
    for (const f of Array.from(list).slice(0, Math.max(0, room))) {
      try { added.push(await prepareImage(f)); } catch (e: any) { toast.error(e.message); }
    }
    setPreparing(false);
    if (added.length) setPhotos(p => [...p, ...added]);
    if (input.current) input.current.value = '';
  }

  const ready = (body.trim() || photos.length) && !preparing;
  async function send() {
    if (!ready || busy) return;
    setBusy(true);
    try {
      await onSend(body.trim(), important, photos);
      setBody(''); setImportant(false); setPhotos([]);
    } catch { }
    finally { setBusy(false); }
  }

  return (
    <form onSubmit={e => { e.preventDefault(); void send(); }} className="space-y-2">
      {previews.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {previews.map((u, i) => (
            <div key={u} className="relative h-16 w-16 overflow-hidden rounded-lg border border-slate-200">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={u} alt={`Picture ${i + 1} to send`} className="h-full w-full object-cover" />
              <button type="button" disabled={busy} onClick={() => setPhotos(photos.filter((_, j) => j !== i))} aria-label={`Remove picture ${i + 1}`}
                className="absolute right-0.5 top-0.5 rounded-full bg-black/60 p-1 text-white"><X className="h-3 w-3" /></button>
            </div>
          ))}
        </div>
      )}
      <div className="flex items-end gap-2">
        <button type="button" onClick={() => input.current?.click()} disabled={busy || preparing || photos.length >= MAX_PHOTOS}
          aria-label="Add a picture" title="Add a picture" className="btn btn-secondary h-11 w-11 flex-shrink-0 !px-0 disabled:opacity-40">
          <Camera className="h-5 w-5" />
        </button>
        <input ref={input} type="file" accept="image/*" multiple className="hidden" onChange={e => add(e.target.files)} />
        <textarea value={body} onChange={e => setBody(e.target.value)} rows={2} maxLength={1000} placeholder={placeholder} aria-label={placeholder}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && window.matchMedia('(pointer: fine)').matches) { e.preventDefault(); void send(); } }}
          className="field min-h-[2.75rem] min-w-0 flex-1 resize-none" />
        <button type="submit" disabled={busy || !ready} className="btn btn-primary h-11 flex-shrink-0 disabled:opacity-40">
          <Send className="h-4 w-4" /> {preparing ? 'Preparing…' : 'Send'}
        </button>
      </div>
      {allowImportant && (
        <label className="flex items-center gap-2 text-xs text-slate-600">
          <input type="checkbox" checked={important} onChange={e => setImportant(e.target.checked)} />
          Important: stays at the top of their screen until they tap “Got it”
        </label>
      )}
    </form>
  );
}
