import { redirect } from 'next/navigation';
import { signIn } from './actions';
import { SubmitButton } from '@/components/submit-button';
import { currentUser, supabaseServer } from '@/lib/supabase';

// Sign in, or sign up: the same magic link does both.
export default async function SignIn({ searchParams }: { searchParams: Promise<{ sent?: string; error?: string }> }) {
  if (await currentUser(await supabaseServer())) redirect('/dashboard');
  const { sent, error } = await searchParams;

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-8 px-5 py-10">
      <div>
        <p className="text-sm font-semibold uppercase tracking-wider text-teal-700">Diorama</p>
        <h1 className="mt-2 text-3xl font-bold leading-tight">Your business, live, with a front desk that never misses a call.</h1>
      </div>

      {sent ? (
        <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
          <p className="font-semibold">Check your email</p>
          <p className="mt-1 text-slate-600">
            We sent a sign-in link to <span className="font-medium text-slate-900">{sent}</span>. Open it on this device to continue.
          </p>
          <a href="/" className="mt-4 inline-block text-sm font-medium text-teal-700">
            Use a different email
          </a>
        </div>
      ) : (
        <form action={signIn} className="flex flex-col gap-3">
          <label htmlFor="email" className="text-sm font-medium">
            Email
          </label>
          <input
            id="email"
            name="email"
            type="email"
            required
            autoComplete="email"
            inputMode="email"
            placeholder="you@yourbusiness.com"
            className="rounded-xl border border-slate-300 bg-white px-4 py-3 text-base outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20"
          />
          <SubmitButton>Email me a sign-in link</SubmitButton>
          <p className="text-sm text-slate-500">New here? The same link creates your account.</p>
        </form>
      )}

      {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
    </main>
  );
}
