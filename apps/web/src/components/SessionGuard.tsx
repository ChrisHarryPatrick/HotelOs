'use client';
import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from '@/store/auth';
import { getAccessToken, idleTooLong, markActive } from '@/lib/tokens';
import { isOnline } from '@/lib/connection';

export function SessionGuard() {
  const qc = useQueryClient();

  useEffect(() => useAuthStore.subscribe((now, before) => {
    if (before.user && before.user.id !== now.user?.id) qc.clear();
  }), [qc]);

  useEffect(() => {
    const check = () => {
      const { user, logout } = useAuthStore.getState();
      // Offline, the person could not sign back in, so it waits for the connection
      if (!user || !getAccessToken() || !isOnline() || !idleTooLong()) return false;
      logout();
      window.location.replace('/login?idle=1');
      return true;
    };
    const used = () => { if (!check()) markActive(); };
    const back = () => { if (document.visibilityState === 'visible') check(); };
    // A page brought back by the Back button still shows what it showed before: check it is still allowed to
    // (offline and still signed in, reloading would only swap the page for a browser error)
    const restored = (e: PageTransitionEvent) => { if (e.persisted && (isOnline() || !getAccessToken())) window.location.reload(); };
    const events = ['pointerdown', 'keydown'] as const;
    events.forEach(e => window.addEventListener(e, used, true));
    document.addEventListener('visibilitychange', back);
    window.addEventListener('pageshow', restored);
    const timer = setInterval(check, 30_000);
    check();
    return () => {
      events.forEach(e => window.removeEventListener(e, used, true));
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener('pageshow', restored);
      clearInterval(timer);
    };
  }, []);

  return null;
}
