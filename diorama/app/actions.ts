'use server';

// Form actions. Each one checks the session itself rather than trusting the page it came from.

import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { currentUser, supabaseServer } from '@/lib/supabase';
import { seedOrg } from '@/lib/seed.ts';
import { configFor, verticals } from '@/verticals/index.ts';

const ORG_COOKIE = { path: '/', httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 60 * 60 * 24 * 365 } as const;

export async function signIn(formData: FormData) {
  const email = String(formData.get('email') ?? '').trim();
  if (!/^\S+@\S+\.\S+$/.test(email)) redirect('/?error=' + encodeURIComponent('Enter your email address.'));

  // Supabase only sends the link to URLs on its redirect allow list, so a forged Origin goes nowhere.
  const origin = (await headers()).get('origin');
  const db = await supabaseServer();
  const { error } = await db.auth.signInWithOtp({ email, options: { emailRedirectTo: `${origin}/auth/confirm` } });
  if (error) redirect('/?error=' + encodeURIComponent(error.message));
  redirect('/?sent=' + encodeURIComponent(email));
}

export async function signOut() {
  const db = await supabaseServer();
  await db.auth.signOut();
  (await cookies()).delete('org');
  redirect('/');
}

export async function createOrg(formData: FormData) {
  const name = String(formData.get('name') ?? '').trim().slice(0, 80);
  const vertical = verticals[String(formData.get('vertical'))];
  if (!name || !vertical) redirect('/onboarding?error=' + encodeURIComponent('Pick a type of business and enter its name.'));

  const db = await supabaseServer();
  if (!(await currentUser(db))) redirect('/');

  const { data: orgId, error } = await db.rpc('create_org', {
    org_name: name,
    org_vertical: vertical.id,
    org_config: configFor(vertical),
  });
  if (error) redirect('/onboarding?error=' + encodeURIComponent(error.message));

  if (formData.get('sample') === 'on') {
    const { data: org, error: readError } = await db.from('orgs').select('id, name, vertical, timezone').eq('id', orgId).single();
    if (readError) throw new Error(readError.message);
    await seedOrg(db, org);
  }

  (await cookies()).set('org', orgId, ORG_COOKIE);
  redirect('/dashboard');
}

// Remembers which org to show. requireOrg() ignores it unless the user is a member.
export async function switchOrg(formData: FormData) {
  (await cookies()).set('org', String(formData.get('org')), ORG_COOKIE);
  redirect('/dashboard');
}
