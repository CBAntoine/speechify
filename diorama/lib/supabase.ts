// Supabase clients for the server, and the helper every signed-in page starts with.

import { createServerClient } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { OrgConfig } from '@/verticals/index.ts';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;

export type Org = {
  id: string;
  slug: string;
  name: string;
  vertical: string;
  config: OrgConfig;
  timezone: string;
  transfer_number: string | null;
  el_agent_id: string | null;
  phone_e164: string | null;
  plan: string;
  minutes_included: number;
  minutes_purchased: number;
  minutes_used: number;
  created_at: string;
};

// The signed-in user's client. Row-level security limits it to their orgs' rows.
export async function supabaseServer() {
  const cookieStore = await cookies();
  return createServerClient(url, publishableKey, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Server Components can't set cookies. proxy.ts refreshes the session instead.
        }
      },
    },
  });
}

// Skips row-level security. Server only (webhooks, scripts), and only ever with an
// org found on the server, never an org id sent by a browser.
export function supabaseAdmin() {
  return createClient(url, process.env.SUPABASE_SECRET_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

// The verified user from the session cookie, or null.
export async function currentUser(db: Awaited<ReturnType<typeof supabaseServer>>) {
  const { data } = await db.auth.getClaims();
  return data?.claims.sub ? { id: data.claims.sub, email: data.claims.email ?? '' } : null;
}

// The signed-in user and the org they're working in. Sends them to sign in or to
// onboarding when needed. The 'org' cookie only picks among orgs the user is a member of.
export async function requireOrg() {
  const db = await supabaseServer();
  const user = await currentUser(db);
  if (!user) redirect('/');

  const { data, error } = await db
    .from('members')
    .select('role, org:orgs(*)')
    .eq('user_id', user.id)
    .order('created_at');
  if (error) throw new Error(error.message);
  const memberships = (data ?? []) as unknown as { role: 'owner' | 'staff'; org: Org }[];
  if (!memberships.length) redirect('/onboarding');

  const chosen = (await cookies()).get('org')?.value;
  const current = memberships.find((m) => m.org.id === chosen) ?? memberships[0];
  return { db, user, org: current.org, role: current.role, orgs: memberships.map((m) => m.org) };
}
