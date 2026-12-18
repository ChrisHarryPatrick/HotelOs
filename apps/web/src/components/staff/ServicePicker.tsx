'use client';
import { cn } from '@/lib/utils';

export const SERVICE_OPTIONS = [
  ['FULL_SERVICE', 'Full service'],
  ['TOWELS_ONLY', 'Towels only'],
  ['SHEETS_ONLY', 'Sheets only'],
  ['OTHER', 'Other'],
] as const;

export const serviceLabel = (v?: string | null) => SERVICE_OPTIONS.find(([k]) => k === v)?.[1] ?? null;

export function ServicePicker({ value, onChange, notes, onNotes }: { value: string; onChange: (v: string) => void; notes: string; onNotes: (v: string) => void }) {
  return (
    <div>
      <div className="mb-1.5 text-sm font-medium text-slate-700">What service did this room get?</div>
      <div className="grid grid-cols-2 gap-2">
        {SERVICE_OPTIONS.map(([k, text]) => (
          <button type="button" key={k} onClick={() => onChange(k)} className={cn('rounded-lg border px-3 py-3 text-sm', value === k ? 'border-brand-500 bg-brand-50 font-semibold text-brand-800' : 'border-slate-200 text-slate-700')}>{text}</button>
        ))}
      </div>
      <textarea value={notes} onChange={e => onNotes(e.target.value)} maxLength={1000} rows={2}
        placeholder={value === 'OTHER' ? 'Describe what you did (required)' : 'Notes for the manager (optional)'}
        className="mt-2 w-full rounded-lg border border-slate-200 p-3 text-base focus:outline-none focus:ring-2 focus:ring-brand-500" />
    </div>
  );
}

export const serviceReady = (isStayover: boolean, value: string, notes: string) =>
  !isStayover || (!!value && (value !== 'OTHER' || notes.trim().length >= 3));
