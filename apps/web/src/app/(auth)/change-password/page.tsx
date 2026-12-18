'use client';
import { getAccessToken, setTokens } from '@/lib/tokens';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { authApi, errorMessage } from '@/lib/api';
import { useAuthStore } from '@/store/auth';
import { homeFor } from '@/lib/roles';

export default function ChangePasswordPage() {
  const router = useRouter();
  const { user, fetchMe, logout } = useAuthStore();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!getAccessToken()) { router.replace('/login'); return; }
    fetchMe();
  }, [fetchMe, router]);

  const problem =
    next && next.length < 10 ? 'Use at least 10 characters.'
    : next && (!/[a-zA-Z]/.test(next) || !/[0-9]/.test(next)) ? 'Include at least one letter and one number.'
    : again && again !== next ? 'The two new passwords do not match.'
    : '';
  const canSubmit = !!current && !!next && !!again && !problem && !busy;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    try {
      const { data } = await authApi.changePassword(current, next);
      setTokens(data);
      await fetchMe();
      toast.success('Password changed');
      router.replace(homeFor(useAuthStore.getState().user?.role));
    } catch (err: any) {
      toast.error(err?.response?.status === 401 ? 'The current password is not correct.' : errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const field = 'field text-base';
  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-900 p-4">
      <form onSubmit={submit} className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-2xl">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Choose a new password</h1>
          <p className="mt-1 text-sm text-slate-500">
            {user?.mustChangePassword ? 'Your manager gave you a temporary password. Choose your own before you continue.' : 'Pick a new password for your account.'}
          </p>
        </div>
        <input type="text" autoComplete="username" value={user?.email ?? ''} readOnly hidden />
        <div>
          <label className="mb-1.5 block text-sm font-medium text-slate-700">{user?.mustChangePassword ? 'Temporary password' : 'Current password'}</label>
          <input type="password" autoComplete="current-password" value={current} onChange={e => setCurrent(e.target.value)} className={field} required />
        </div>
        <div>
          <label className="mb-1.5 block text-sm font-medium text-slate-700">New password</label>
          <input type="password" autoComplete="new-password" value={next} onChange={e => setNext(e.target.value)} className={field} required />
          <p className="mt-1 text-xs text-slate-400">At least 10 characters, with a letter and a number.</p>
        </div>
        <div>
          <label className="mb-1.5 block text-sm font-medium text-slate-700">New password again</label>
          <input type="password" autoComplete="new-password" value={again} onChange={e => setAgain(e.target.value)} className={field} required />
        </div>
        {problem && <p className="text-sm text-red-600">{problem}</p>}
        <button type="submit" disabled={!canSubmit} className="w-full rounded-lg bg-brand-600 py-3 text-sm font-medium text-white transition hover:bg-brand-700 disabled:opacity-50">
          {busy ? 'Saving…' : 'Save password'}
        </button>
        <button type="button" onClick={() => { logout(); router.replace('/login'); }} className="w-full text-center text-sm text-slate-400 underline">Sign out</button>
      </form>
    </div>
  );
}
