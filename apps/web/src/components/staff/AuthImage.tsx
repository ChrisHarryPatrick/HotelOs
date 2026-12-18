'use client';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { X } from 'lucide-react';

// Pictures need the signed-in token, so they are fetched with it and shown from memory (never a public link).
export function AuthImage({ url, alt, className, zoomable = false }: { url: string; alt: string; className?: string; zoomable?: boolean }) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let objectUrl: string | null = null;
    let cancelled = false;
    setSrc(null); setFailed(false);
    api.get(url, { responseType: 'blob' })
      .then(r => { if (cancelled) return; objectUrl = URL.createObjectURL(r.data); setSrc(objectUrl); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [url]);

  if (failed) return <div className={`${className ?? ''} flex items-center justify-center bg-slate-100 text-xs text-slate-400`}>Photo unavailable</div>;
  if (!src) return <div className={`${className ?? ''} animate-pulse bg-slate-100`} />;
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={alt} className={`${className ?? ''} ${zoomable ? 'cursor-zoom-in' : ''}`} onClick={zoomable ? () => setOpen(true) : undefined} />
      {open && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/90 p-3" onClick={() => setOpen(false)}>
          <button className="absolute top-4 right-4 rounded-full bg-white/15 p-2 text-white" aria-label="Close picture"><X className="h-6 w-6" /></button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt={alt} className="max-h-full max-w-full object-contain" />
        </div>
      )}
    </>
  );
}
