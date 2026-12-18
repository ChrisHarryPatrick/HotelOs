'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/store/auth';
import { Area, areaOf, homeFor } from '@/lib/roles';
import { getAccessToken, idleTooLong } from '@/lib/tokens';

export function useSession(area: Area | 'staff') {
  const router = useRouter();
  const fetchMe = useAuthStore(s => s.fetchMe);
  const user = useAuthStore(s => s.user);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!getAccessToken()) { useAuthStore.setState({ user: null, isAuthenticated: false }); router.replace('/login'); return; }
      if (idleTooLong()) { useAuthStore.getState().logout(); router.replace('/login?idle=1'); return; }
      await fetchMe();
      if (cancelled) return;
      const me = useAuthStore.getState().user;
      if (!me) { router.replace('/login'); return; }
      if (me.mustChangePassword) { router.replace('/change-password'); return; }
      const mine = areaOf(me.role);
      const allowed = area === 'staff' ? mine !== 'manager' : mine === area;
      if (!allowed) { router.replace(homeFor(me.role)); return; }
      setReady(true);
    })();
    return () => { cancelled = true; };
  }, [area, fetchMe, router]);

  return { ready, user, propertyId: user?.propertyId ?? undefined };
}
