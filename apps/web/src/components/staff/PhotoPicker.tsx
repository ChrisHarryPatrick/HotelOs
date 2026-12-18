'use client';
import { useEffect, useRef, useState } from 'react';
import { Camera, X } from 'lucide-react';
import { prepareImage } from '@/lib/image';
import { toast } from 'sonner';

const MAX = 5;

export function PhotoPicker({ files, onChange, disabled }: { files: File[]; onChange: (f: File[]) => void; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [previews, setPreviews] = useState<string[]>([]);

  useEffect(() => {
    const urls = files.map(f => URL.createObjectURL(f));
    setPreviews(urls);
    return () => urls.forEach(u => URL.revokeObjectURL(u));
  }, [files]);

  async function add(list: FileList | null) {
    if (!list?.length) return;
    const room = MAX - files.length;
    if (list.length > room) toast.error(`You can add ${MAX} photos. ${room > 0 ? `Only the first ${room} were added.` : ''}`);
    setBusy(true);
    const added: File[] = [];
    for (const f of Array.from(list).slice(0, Math.max(0, room))) {
      try { added.push(await prepareImage(f)); } catch (e: any) { toast.error(e.message); }
    }
    setBusy(false);
    if (added.length) onChange([...files, ...added]);
    if (input.current) input.current.value = '';
  }

  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {previews.map((u, i) => (
          <div key={u} className="relative h-20 w-20 overflow-hidden rounded-lg border border-slate-200">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={u} alt={`Photo ${i + 1}`} className="h-full w-full object-cover" />
            <button type="button" disabled={disabled} onClick={() => onChange(files.filter((_, j) => j !== i))}
              className="absolute right-0.5 top-0.5 rounded-full bg-black/60 p-1 text-white" aria-label={`Remove photo ${i + 1}`}><X className="h-3 w-3" /></button>
          </div>
        ))}
        {files.length < MAX && (
          <button type="button" disabled={disabled || busy} onClick={() => input.current?.click()}
            className="flex h-20 w-20 flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-slate-300 text-xs text-slate-500 active:bg-slate-50 disabled:opacity-50">
            <Camera className="h-5 w-5" />{busy ? 'Preparing…' : 'Add photo'}
          </button>
        )}
      </div>
      <input ref={input} type="file" accept="image/*" multiple className="hidden" onChange={e => add(e.target.files)} />
      <p className="mt-1.5 text-xs text-slate-400">Up to {MAX} photos.</p>
    </div>
  );
}
