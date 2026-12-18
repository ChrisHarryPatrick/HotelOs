'use client';
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Copy, KeyRound, X } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';

export function LoginModal({ employee, propertyId, onClose }: { employee: any; propertyId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const base = `/properties/${propertyId}/employees/${employee.id}/account`;
  const acct = employee.account as null | { email: string; status: string; mustChangePassword: boolean; lastLoginAt?: string | null };
  const [email, setEmail] = useState(employee.email ?? '');
  const [issued, setIssued] = useState<null | { email: string; temporaryPassword: string }>(null);
  const [confirmOff, setConfirmOff] = useState(false);
  const kind = employee.department === 'MAINTENANCE' ? 'maintenance' : 'housekeeper';
  const refresh = () => qc.invalidateQueries({ queryKey: ['employees'] });

  const create = useMutation({
    mutationFn: () => api.post(base, { email: email.trim() }).then(r => r.data),
    onSuccess: d => { setIssued(d); refresh(); },
    onError: e => toast.error(errorMessage(e, 'Could not create the login.')),
  });
  const reset = useMutation({
    mutationFn: () => api.post(`${base}/reset-password`).then(r => r.data),
    onSuccess: d => { setIssued(d); refresh(); },
    onError: e => toast.error(errorMessage(e, 'Could not reset the password.')),
  });
  const setStatus = useMutation({
    mutationFn: (status: 'active' | 'disabled') => api.patch(base, { status }).then(r => r.data),
    onSuccess: (_d, status) => { toast.success(status === 'disabled' ? 'Login turned off' : 'Login turned on'); setConfirmOff(false); refresh(); onClose(); },
    onError: e => toast.error(errorMessage(e)),
  });

  async function copy(text: string) {
    try { await navigator.clipboard.writeText(text); toast.success('Copied'); } catch { toast.error('Copy did not work. Select the text and copy it by hand.'); }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="w-full max-w-md space-y-4 rounded-xl bg-white p-5 shadow-xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 font-semibold text-slate-900"><KeyRound className="h-4 w-4 text-brand-600" />App login</h2>
          <button onClick={onClose} aria-label="Close"><X className="h-4 w-4 text-slate-400" /></button>
        </div>
        <p className="text-sm text-slate-600">{employee.firstName} {employee.lastName} · {kind === 'maintenance' ? 'Maintenance' : 'Housekeeping'}</p>

        {issued ? (
          <div className="space-y-3">
            <p className="text-sm text-slate-600">Give these to {employee.firstName}. <strong>The password is shown only now</strong>, and they must choose their own when they sign in.</p>
            <div className="space-y-2 rounded-lg bg-slate-50 p-3 text-sm">
              <div><span className="text-slate-400">Email: </span><span className="font-medium text-slate-800">{issued.email}</span></div>
              <div className="flex items-center justify-between gap-2">
                <div><span className="text-slate-400">Temporary password: </span><span className="select-all font-mono font-semibold text-slate-900">{issued.temporaryPassword}</span></div>
                <button onClick={() => copy(issued.temporaryPassword)} className="rounded p-1.5 hover:bg-slate-200" aria-label="Copy password"><Copy className="h-4 w-4 text-slate-500" /></button>
              </div>
            </div>
            <button onClick={onClose} className="w-full rounded-lg bg-brand-600 py-2 text-sm font-medium text-white hover:bg-brand-700">Done</button>
          </div>
        ) : !acct ? (
          <form className="space-y-3" onSubmit={e => { e.preventDefault(); if (email.trim() && !create.isPending) create.mutate(); }}>
            <p className="text-sm text-slate-500">
              {kind === 'maintenance'
                ? 'With a login they will see the jobs you assign, with the photos and room details.'
                : 'With a login they will see their schedule, the rooms assigned to them each day, and the rooms they finished.'}
            </p>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Their sign-in email</label>
              <input type="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="name@example.com" className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500" />
              <p className="mt-1 text-xs text-slate-400">Each person needs their own email. It is only used to sign in.</p>
            </div>
            <button type="submit" disabled={create.isPending || !email.trim()} className="w-full rounded-lg bg-brand-600 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60">{create.isPending ? 'Creating…' : 'Create login'}</button>
          </form>
        ) : (
          <div className="space-y-3">
            <div className="space-y-1 rounded-lg bg-slate-50 p-3 text-sm">
              <div><span className="text-slate-400">Email: </span><span className="font-medium text-slate-800">{acct.email}</span></div>
              <div><span className="text-slate-400">Status: </span><span className={acct.status === 'active' ? 'font-medium text-green-700' : 'font-medium text-slate-500'}>{acct.status === 'active' ? 'On' : 'Turned off'}</span>{acct.mustChangePassword && acct.status === 'active' && <span className="ml-2 text-xs text-amber-600">has not chosen a password yet</span>}</div>
              <div><span className="text-slate-400">Last sign-in: </span><span className="text-slate-700">{acct.lastLoginAt ? new Date(acct.lastLoginAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'never'}</span></div>
            </div>
            <button onClick={() => reset.mutate()} disabled={reset.isPending} className="w-full rounded-lg border border-slate-200 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60">{reset.isPending ? 'Resetting…' : 'Reset password (they forgot it)'}</button>
            {acct.status === 'active' ? (
              confirmOff ? (
                <div className="space-y-2 rounded-lg border border-red-100 bg-red-50 p-3">
                  <p className="text-sm text-red-800">{employee.firstName} will be signed out and cannot sign in until you turn the login back on.</p>
                  <div className="flex gap-2">
                    <button onClick={() => setConfirmOff(false)} className="flex-1 rounded-lg bg-white py-2 text-sm text-slate-600 ring-1 ring-slate-200">Keep it on</button>
                    <button onClick={() => setStatus.mutate('disabled')} disabled={setStatus.isPending} className="flex-1 rounded-lg bg-red-600 py-2 text-sm font-medium text-white disabled:opacity-60">Turn off</button>
                  </div>
                </div>
              ) : <button onClick={() => setConfirmOff(true)} className="w-full rounded-lg py-2 text-sm font-medium text-red-600 hover:bg-red-50">Turn off this login</button>
            ) : (
              <button onClick={() => setStatus.mutate('active')} disabled={setStatus.isPending} className="w-full rounded-lg bg-brand-600 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60">Turn login back on</button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
