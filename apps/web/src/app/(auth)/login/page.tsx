'use client';
import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertTriangle, Eye, EyeOff } from 'lucide-react';
import { useAuthStore } from '@/store/auth';
import { errorMessage } from '@/lib/api';
import { homeFor } from '@/lib/roles';
import { Logo } from '@/components/ui/Logo';
import { BoardPreview } from '@/components/marketing/BoardPreview';

function LoginForm() {
  const router = useRouter();
  const idle = useSearchParams().get('idle') === '1';
  const login = useAuthStore(s => s.login);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const me = await login(email, password);
      router.push(me.mustChangePassword ? '/change-password' : homeFor(me.role));
    } catch (err: any) {
      setError(err?.response?.status === 401 ? 'That email and password do not match. Check both, or ask your manager to reset it.' : errorMessage(err, 'Could not sign in. Check that this phone is on the hotel Wi-Fi.'));
      setLoading(false);
    }
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <aside className="hidden flex-col justify-between gap-8 bg-slate-900 p-10 text-white lg:flex">
        <Logo tone="dark" />
        <div className="max-w-xl">
          <p className="font-display text-4xl font-bold leading-[1.08]">Every housekeeper knows the next room.</p>
          <p className="mt-4 max-w-md text-sm text-white/70">Check-outs ordered by who is still arriving, work shared out by minutes, and repairs sent with a photo.</p>
          <div className="mt-8"><BoardPreview compact /></div>
        </div>
        <Link href="/product" className="text-sm font-semibold text-brand-200 underline-offset-4 hover:underline">What HotelOS does at a hotel →</Link>
      </aside>

      <main className="flex flex-col items-center justify-center px-5 py-10">
        <div className="w-full max-w-sm">
          <Logo className="mb-8 lg:hidden" />
          <h1 className="text-2xl font-bold">Sign in</h1>
          <p className="mt-1 text-sm text-slate-500">Managers, housekeeping and maintenance use the same page.</p>

          {idle && <p className="mt-5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">You were signed out because the page was not used for a while.</p>}
          {error && (
            <p role="alert" className="mt-5 flex gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" />{error}
            </p>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label htmlFor="email" className="mb-1.5 block text-sm font-semibold text-slate-700">Email</label>
              <input id="email" type="email" value={email} onChange={e => setEmail(e.target.value)} required autoFocus autoComplete="username" placeholder="you@yourhotel.com" className="field" />
            </div>
            <div>
              <label htmlFor="password" className="mb-1.5 block text-sm font-semibold text-slate-700">Password</label>
              <div className="relative">
                <input id="password" type={show ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)} onKeyUp={e => setCapsLock(e.getModifierState('CapsLock'))} required autoComplete="current-password" className="field pr-11" />
                <button type="button" onClick={() => setShow(v => !v)} aria-label={show ? 'Hide password' : 'Show password'} className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-slate-400 hover:text-slate-700">
                  {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {capsLock && <p className="mt-1 text-xs font-medium text-amber-700">Caps Lock is on.</p>}
            </div>
            <button type="submit" disabled={loading} className="btn btn-primary w-full" style={{ ['--control-h' as string]: '2.75rem' }}>
              {loading ? 'Signing in…' : 'Sign in'}
            </button>
          </form>

          <p className="mt-6 text-center text-sm text-slate-500 lg:hidden"><Link href="/product" className="font-semibold text-brand-700 hover:underline">What is HotelOS?</Link></p>
        </div>
      </main>
    </div>
  );
}

export default function LoginPage() {
  return <Suspense fallback={null}><LoginForm /></Suspense>;
}
