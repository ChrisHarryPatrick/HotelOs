'use client';
import { useState } from 'react';
import { Menu, Search } from 'lucide-react';
import { Sidebar } from '@/components/layout/Sidebar';
import { CommandMenu, OPEN_SEARCH } from '@/components/layout/CommandMenu';
import { Loading } from '@/components/ui/states';
import { NotificationCenter } from '@/components/layout/NotificationCenter';
import { useSession } from '@/lib/session';
import { useAuthStore } from '@/store/auth';

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { ready } = useSession('manager');
  const user = useAuthStore(s => s.user);
  const [menuOpen, setMenuOpen] = useState(false);

  if (!ready) {
    return <div className="mx-auto max-w-3xl p-8"><Loading rows={4} /></div>;
  }

  return (
    <div className="flex min-h-screen bg-canvas">
      <NotificationCenter />
      <CommandMenu />
      <Sidebar open={menuOpen} onClose={() => setMenuOpen(false)} />
      <main className="min-h-screen min-w-0 flex-1 overflow-auto lg:ml-60">
        <div className="sticky top-0 z-20 flex items-center gap-3 bg-slate-900 px-4 py-3 text-white lg:hidden">
          <button onClick={() => setMenuOpen(true)} className="rounded-lg p-1.5 hover:bg-white/10" aria-label="Open menu"><Menu className="h-5 w-5" /></button>
          <span className="flex-1 truncate text-sm font-semibold">{user?.property?.name ?? 'HotelOS'}</span>
          <button onClick={() => window.dispatchEvent(new Event(OPEN_SEARCH))} className="rounded-lg p-1.5 hover:bg-white/10" aria-label="Find a room or page"><Search className="h-5 w-5" /></button>
        </div>
        <div className="max-w-[1600px] mx-auto p-4 sm:p-6">
          {children}
        </div>
      </main>
    </div>
  );
}
