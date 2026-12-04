// The magic link in the sign-in email lands here and turns into a session cookie.
// With the token-hash email template (see README) the link works in any browser.
// Supabase's default template sends a PKCE code instead, which only works in the
// browser that asked for the link.

import type { EmailOtpType } from '@supabase/supabase-js';
import { redirect } from 'next/navigation';
import type { NextRequest } from 'next/server';
import { supabaseServer } from '@/lib/supabase';

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const tokenHash = params.get('token_hash');
  const type = params.get('type') as EmailOtpType | null;
  const code = params.get('code');

  const db = await supabaseServer();
  const { error } =
    tokenHash && type
      ? await db.auth.verifyOtp({ token_hash: tokenHash, type })
      : code
        ? await db.auth.exchangeCodeForSession(code)
        : { error: new Error('This sign-in link is incomplete. Request a new one.') };

  if (error) redirect('/?error=' + encodeURIComponent(error.message));
  redirect('/dashboard');
}
