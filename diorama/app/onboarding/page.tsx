import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createOrg } from '../actions';
import { SubmitButton } from '@/components/submit-button';
import { currentUser, supabaseServer } from '@/lib/supabase';
import { verticals } from '@/verticals/index.ts';

// Pick a vertical and name the business. Also used to add a second business.
export default async function Onboarding({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const db = await supabaseServer();
  const user = await currentUser(db);
  if (!user) redirect('/');
  const { count } = await db.from('members').select('org_id', { count: 'exact', head: true }).eq('user_id', user.id);
  const { error } = await searchParams;

  return (
    <main className="mx-auto max-w-md px-5 py-8">
      {!!count && (
        <Link href="/dashboard" className="text-sm font-medium text-teal-700">
          ← Back
        </Link>
      )}
      <h1 className="mt-2 text-2xl font-bold">{count ? 'Add a business' : 'Set up your business'}</h1>
      <p className="mt-1 text-slate-600">This sets the words, pipeline and 3D scene you'll see.</p>

      <form action={createOrg} className="mt-6 flex flex-col gap-5">
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 text-sm font-medium">What kind of business?</legend>
          {Object.values(verticals).map((v, i) => (
            <label
              key={v.id}
              className="flex cursor-pointer gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200 has-[:checked]:ring-2 has-[:checked]:ring-teal-600"
            >
              <input type="radio" name="vertical" value={v.id} defaultChecked={i === 0} className="mt-1 accent-teal-700" />
              <span>
                <span className="block font-semibold">{v.label}</span>
                <span className="block text-sm text-slate-600">
                  {v.stages.map((s) => s.label).join(' → ')}
                </span>
              </span>
            </label>
          ))}
        </fieldset>

        <label className="flex flex-col gap-2">
          <span className="text-sm font-medium">Business name</span>
          <input
            name="name"
            required
            maxLength={80}
            autoComplete="organization"
            placeholder="Maple Grove Dental"
            className="rounded-xl border border-slate-300 bg-white px-4 py-3 text-base outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20"
          />
        </label>

        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" name="sample" defaultChecked className="mt-0.5 size-4 accent-teal-700" />
          <span>
            <span className="font-medium">Fill it with a sample day</span>
            <span className="block text-slate-600">Made-up customers, calls and bookings so you can look around.</span>
          </span>
        </label>

        <SubmitButton>Create</SubmitButton>
        {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      </form>
    </main>
  );
}
