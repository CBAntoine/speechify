// Refill an org with its vertical's demo day, with times relative to right now.
// It deletes the org's contacts, deals, calls and activities first, so only point it
// at demo orgs.
//
//   npm run seed                  list orgs
//   npm run seed -- <org-slug>    wipe and reseed that org

import { createClient } from '@supabase/supabase-js';
import { seedOrg } from '../lib/seed.ts';

try {
  process.loadEnvFile('.env.local');
} catch {
  // Fine if the variables come from the shell instead.
}
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secret = process.env.SUPABASE_SECRET_KEY;
if (!url || !secret) {
  console.error('Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY in .env.local first.');
  process.exit(1);
}
const db = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });

const slug = process.argv[2];
if (!slug) {
  const { data, error } = await db.from('orgs').select('slug, name, vertical').order('created_at');
  if (error) throw new Error(error.message);
  if (!data.length) console.log('No orgs yet. Sign up in the app and create one first.');
  for (const o of data) console.log(`${o.slug.padEnd(32)} ${o.vertical.padEnd(18)} ${o.name}`);
  console.log('\nReseed one with: npm run seed -- <slug>');
  process.exit(0);
}

const { data: org, error } = await db.from('orgs').select('id, name, vertical, timezone').eq('slug', slug).maybeSingle();
if (error) throw new Error(error.message);
if (!org) {
  console.error(`No org with slug "${slug}". Run npm run seed to list them.`);
  process.exit(1);
}
const counts = await seedOrg(db, org);
console.log(`Reseeded ${org.name}:`, counts);
