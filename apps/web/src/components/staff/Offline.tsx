'use client';
import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CloudOff, RefreshCw, X } from 'lucide-react';
import { onConnectionChange, isOnline, useOnline } from '@/lib/connection';
import { dismiss, flush, loadOutbox, setOnSent, useOutbox } from '@/lib/outbox';
import { useAuthStore } from '@/store/auth';
import { pendingMessage } from '@/lib/messages';

const REFRESH = ['hk-day', 'hk-history', 'hk-issues', 'tech-jobs', 'tech-job', 'my-messages'];

export function OfflineStatus() {
  const qc = useQueryClient();
  const online = useOnline();
  const userId = useAuthStore(s => s.user?.id);
  const items = useOutbox();
  const waiting = items.filter(i => !i.error);
  const refused = items.filter(i => i.error);

  useEffect(() => {
    setOnSent(() => Promise.all(REFRESH.map(k => qc.invalidateQueries({ queryKey: [k] }))));
    if (!userId) return;
    const go = () => { void flush(); };
    loadOutbox().then(go);
    const stop = onConnectionChange(() => { if (isOnline()) go(); });
    const timer = setInterval(go, 10_000);
    window.addEventListener('focus', go);
    return () => { stop(); clearInterval(timer); window.removeEventListener('focus', go); };
  }, [qc, userId]);

  return (
    <div className="space-y-2" aria-live="polite">
      {!online && (
        <div className="flex gap-2 rounded-xl bg-slate-800 p-3 text-sm text-white" role="status">
          <CloudOff className="mt-0.5 h-4 w-4 flex-shrink-0" />
          <div>
            <p className="font-semibold">No connection to the hotel system</p>
            <p className="text-slate-300">Carry on: what you do is saved on this phone and sent when you are back on the wifi. Keep this page open and do not refresh it.</p>
            {waiting.length > 0 && <p className="mt-1 text-slate-300">Waiting to send: {waiting.map(i => i.label).join(', ')}</p>}
          </div>
        </div>
      )}
      {online && waiting.length > 0 && (
        <div className="flex items-center gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900" role="status">
          <RefreshCw className="h-4 w-4 flex-shrink-0 animate-spin" />
          <span>Sending {waiting.length} saved {waiting.length === 1 ? 'action' : 'actions'}…</span>
        </div>
      )}
      {refused.map(i => (
        <div key={i.id} className="flex gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800" role="alert">
          <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">Not saved: {i.label}</p>
            <p>{i.error} {i.effect.target === 'message' ? <>Your message was: “{pendingMessage(i).body || 'a picture'}”</> : 'Tell your manager if the work was done.'}</p>
          </div>
          <button onClick={() => dismiss(i.id)} aria-label="Dismiss" className="self-start p-1"><X className="h-4 w-4" /></button>
        </div>
      ))}
    </div>
  );
}
