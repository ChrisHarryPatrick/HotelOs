'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

const CONTACT = process.env.NEXT_PUBLIC_CONTACT_EMAIL;

// Offers only what works here: sign-up when this server takes sign-ups, an email when an address is set, else sign-in.
export function Cta({ dark = false }: { dark?: boolean }) {
  const { data } = useQuery({ queryKey: ['registration'], queryFn: () => api.get('/auth/registration').then(r => r.data), retry: false, staleTime: 60_000 });
  const primary = data?.open
    ? { href: '/register', label: 'Set up your hotel' }
    : CONTACT
      ? { href: `mailto:${CONTACT}?subject=${encodeURIComponent('HotelOS at our hotel')}`, label: 'Ask about your hotel' }
      : null;
  const second = cn('btn', dark ? 'border-white/20 text-white hover:bg-white/10' : 'btn-secondary');
  return (
    <div className="flex flex-wrap items-center gap-3" style={{ ['--control-h' as string]: '2.75rem' }}>
      {primary && <a href={primary.href} className="btn btn-primary px-5">{primary.label}<ArrowRight className="h-4 w-4" /></a>}
      <Link href="/login" className={primary ? second : 'btn btn-primary px-5'}>Sign in</Link>
    </div>
  );
}
