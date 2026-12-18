import type { Metadata } from 'next';
import Link from 'next/link';
import { Logo } from '@/components/ui/Logo';
import { BoardPreview } from '@/components/marketing/BoardPreview';
import { Cta } from '@/components/marketing/Cta';

export const metadata: Metadata = { title: 'Know which rooms to clean first' };

const SHIFT_PROBLEMS = [
  ['Every check-out gets called urgent', 'Priority comes from who is still arriving', 'A check-out jumps the queue only when a guest is booked into that room, or no ready room of its type is left.'],
  ['One cart has five check-outs, another has two', 'Rooms are shared out by minutes', '35 minutes for a check-out, 20 for a stayover, and each housekeeper gets one unbroken run of rooms.'],
  ['Stayover service days get missed', 'Service follows the length of stay', 'The weekly plan shows which days each stayover is due and how many hands the day needs.'],
  ['A leaking faucet travels by sticky note', 'Staff send it with a photo', 'Guest damage is filed on its own. A job is closed only after a manager approves it.'],
  ['Someone asks for Friday off', 'You see the gap before you approve', 'The request shows whether that day would be short of housekeeping hours.'],
  ['Wi-Fi drops at the end of the hall', 'The phone keeps the list on screen', 'Start and finish taps are saved on the phone and sent when the signal returns.'],
];
const DAY = [
  ['Morning', 'Upload the guest list PDF, check the rooms it found, and create the day’s jobs.'],
  ['9:00', 'Housekeepers open their phones and start on stayovers while check-out guests are still in bed.'],
  ['11:00', 'Check-out time. Those rooms move up each list, the ones with arrivals first.'],
  ['3:00', 'Check-in. The dashboard shows what is ready and what is still open, by room.'],
];

export default function ProductPage() {
  return (
    <div className="min-h-screen bg-canvas">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4">
        <Logo />
        <Link href="/login" className="btn btn-secondary">Sign in</Link>
      </header>

      <main>
        <section className="mx-auto grid max-w-6xl items-center gap-10 px-5 pb-16 pt-6 lg:grid-cols-[1.05fr_1fr] lg:pt-14">
          <div>
            <p className="eyebrow">Housekeeping and maintenance for hotels</p>
            <h1 className="mt-3 text-4xl font-bold leading-[1.05] text-slate-900 sm:text-5xl">Have the right rooms ready when guests walk in.</h1>
            <p className="mt-5 max-w-lg text-base leading-relaxed text-slate-600">
              HotelOS tells each housekeeper which room is next and shows you what is still open before check-in. Repairs, schedules and time off sit on the same screen.
            </p>
            <div className="mt-7"><Cta /></div>
            <p className="mt-4 text-sm text-slate-500">Runs on a computer at your hotel. Staff use their own phones on your Wi-Fi, with nothing to install.</p>
          </div>
          <BoardPreview />
        </section>

        <section className="border-y border-line bg-white">
          <div className="mx-auto max-w-6xl px-5 py-14">
            <h2 className="text-2xl font-bold text-slate-900">What changes on a shift</h2>
            <dl className="mt-6 divide-y divide-line border-y border-line">
              {SHIFT_PROBLEMS.map(([before, after, how]) => (
                <div key={before} className="grid gap-1 py-4 md:grid-cols-[1fr_1fr_1.4fr] md:gap-6">
                  <dt className="text-sm text-slate-500">{before}</dt>
                  <dd className="text-sm font-semibold text-slate-900">{after}</dd>
                  <dd className="text-sm text-slate-600">{how}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-5 py-14">
          <h2 className="text-2xl font-bold text-slate-900">One day with it</h2>
          <ol className="mt-6 grid gap-px overflow-hidden rounded-xl border border-line bg-line md:grid-cols-4">
            {DAY.map(([when, what]) => (
              <li key={when} className="bg-white p-5">
                <div className="num text-lg font-semibold text-brand-700">{when}</div>
                <p className="mt-2 text-sm text-slate-600">{what}</p>
              </li>
            ))}
          </ol>
          <p className="mt-4 text-xs text-slate-500">Times shown are 11:00 check-out and 3:00 check-in.</p>
        </section>

        <section className="bg-slate-900 text-white">
          <div className="mx-auto flex max-w-6xl flex-col items-start gap-6 px-5 py-14 md:flex-row md:items-center md:justify-between">
            <div>
              <h2 className="text-2xl font-bold">Try it on tomorrow’s guest list.</h2>
              <p className="mt-2 max-w-md text-sm text-white/70">Each person signs in and sees only their own screens: managers, housekeepers and maintenance.</p>
            </div>
            <Cta dark />
          </div>
        </section>
      </main>
    </div>
  );
}
