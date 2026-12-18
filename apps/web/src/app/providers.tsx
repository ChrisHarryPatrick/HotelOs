'use client';
import { QueryClient, QueryClientProvider, focusManager } from '@tanstack/react-query';
import { ReactQueryDevtools } from '@tanstack/react-query-devtools';
import { Toaster } from 'sonner';
import { useState } from 'react';
import { SessionGuard } from '@/components/SessionGuard';

// Phones do not always announce a return to the app the same way, so listen for each of them
if (typeof window !== 'undefined') {
  focusManager.setEventListener(onFocus => {
    const back = () => { if (document.visibilityState === 'visible') onFocus(); };
    const events = ['focus', 'pageshow'] as const;
    events.forEach(e => window.addEventListener(e, back));
    document.addEventListener('visibilitychange', back);
    return () => { events.forEach(e => window.removeEventListener(e, back)); document.removeEventListener('visibilitychange', back); };
  });
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(() => new QueryClient({
    defaultOptions: {
      queries: { staleTime: 30_000, retry: 1, networkMode: 'always' },
      mutations: { retry: 0, networkMode: 'always' },
    },
  }));

  return (
    <QueryClientProvider client={queryClient}>
      <SessionGuard />
      {children}
      <Toaster position="top-right" richColors />
      {process.env.NEXT_PUBLIC_QUERY_DEVTOOLS === 'true' && <ReactQueryDevtools initialIsOpen={false} />}
    </QueryClientProvider>
  );
}
