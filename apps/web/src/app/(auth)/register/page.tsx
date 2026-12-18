'use client';
import { setTokens } from '@/lib/tokens';
import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Logo } from '@/components/ui/Logo';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/store/auth';
import { api } from '@/lib/api';
import { toast } from 'sonner';

export default function RegisterPage() {
  const router = useRouter();
  const fetchMe = useAuthStore(s => s.fetchMe);
  const [form, setForm] = useState({ organizationName: '', firstName: '', lastName: '', email: '', password: '' });
  const [loading, setLoading] = useState(false);
  const registration = useQuery({ queryKey: ['registration'], queryFn: () => api.get('/auth/registration').then(r => r.data), retry: false });

  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => setForm(f => ({ ...f, [k]: e.target.value }));

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const { data } = await api.post('/auth/register', form);
      setTokens(data);
      await fetchMe();
      router.push('/dashboard');
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Registration failed');
    } finally {
      setLoading(false);
    }
  }

  const closed = registration.data?.open === false;

  return (
    <div className="flex min-h-screen items-center justify-center px-5 py-10">
      <div className="w-full max-w-sm">
        <Logo className="mb-8" />
        <h1 className="text-2xl font-bold">{closed ? 'Sign-up is switched off' : 'Set up your hotel'}</h1>
        {closed ? (
          <>
            <p className="mt-2 text-sm text-slate-600">This HotelOS server belongs to one hotel and is not taking new ones. If you work here, ask your manager for a login.</p>
            <Link href="/login" className="btn btn-primary mt-5">Go to sign in</Link>
          </>
        ) : (
          <>
            <p className="mt-1 text-sm text-slate-500">This makes the owner’s account. You add rooms and staff afterwards.</p>
            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              {[
                { key: 'organizationName', label: 'Hotel name', placeholder: 'Harborview Inn', type: 'text', auto: 'organization' },
                { key: 'firstName', label: 'First name', placeholder: 'Rosa', type: 'text', auto: 'given-name' },
                { key: 'lastName', label: 'Last name', placeholder: 'Martinez', type: 'text', auto: 'family-name' },
                { key: 'email', label: 'Work email', placeholder: 'rosa@yourhotel.com', type: 'email', auto: 'email' },
                { key: 'password', label: 'Password (at least 8 characters)', placeholder: '', type: 'password', auto: 'new-password' },
              ].map(f => (
                <div key={f.key}>
                  <label htmlFor={f.key} className="mb-1.5 block text-sm font-semibold text-slate-700">{f.label}</label>
                  <input id={f.key} type={f.type} autoComplete={f.auto} value={(form as any)[f.key]} onChange={set(f.key)} required minLength={f.key === 'password' ? 8 : undefined} placeholder={f.placeholder} className="field" />
                </div>
              ))}
              <button type="submit" disabled={loading} className="btn btn-primary w-full" style={{ ['--control-h' as string]: '2.75rem' }}>
                {loading ? 'Creating account…' : 'Create account'}
              </button>
            </form>
            <p className="mt-6 text-center text-sm text-slate-500">Already have a login? <Link href="/login" className="font-semibold text-brand-700 hover:underline">Sign in</Link></p>
          </>
        )}
      </div>
    </div>
  );
}
