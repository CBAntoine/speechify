'use client';

import { useFormStatus } from 'react-dom';

// A submit button that disables itself while its form's action runs, so a slow
// phone connection doesn't get double taps.
export function SubmitButton({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className={`w-full rounded-xl bg-slate-900 px-4 py-3 font-semibold text-white disabled:opacity-60 ${className}`}
    >
      {pending ? 'One moment…' : children}
    </button>
  );
}
