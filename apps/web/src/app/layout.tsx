import type { Metadata, Viewport } from 'next';
import { Bricolage_Grotesque, IBM_Plex_Mono, Instrument_Sans } from 'next/font/google';
import './globals.css';
import { Providers } from './providers';

// Next downloads these once and serves them from this computer, so phones need no internet for them
const sans = Instrument_Sans({ subsets: ['latin'], variable: '--font-sans' });
const display = Bricolage_Grotesque({ subsets: ['latin'], variable: '--font-display' });
const mono = IBM_Plex_Mono({ subsets: ['latin'], weight: ['400', '500', '600'], variable: '--font-mono' });

export const metadata: Metadata = {
  title: { template: '%s | HotelOS', default: 'HotelOS · Housekeeping and maintenance' },
  description: 'Know which rooms to clean first, share the work fairly, and keep maintenance moving.',
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#171716' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${display.variable} ${mono.variable}`}>
      <body className="min-h-screen bg-canvas font-sans text-slate-900 antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
