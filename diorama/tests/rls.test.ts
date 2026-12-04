// Proves row-level security keeps orgs apart, through the same publishable-key client
// the browser uses. Runs against the Supabase project in .env.local: it creates two
// throwaway users with an org each, and deletes them at the end.
// Run: npm run test:rls

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

try {
  process.loadEnvFile('.env.local');
} catch {
  // Fine if the variables come from the shell instead.
}
const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const noSession = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(url, process.env.SUPABASE_SECRET_KEY!, noSession);

const CRM_TABLES = ['contacts', 'deals', 'activities', 'calls'];
const ALL_TABLES = ['orgs', 'members', ...CRM_TABLES];
const run = Math.random().toString(36).slice(2, 8);

type Tenant = { db: SupabaseClient; userId: string; orgId: string; contactId: string; dealId: string };
let a: Tenant;
let b: Tenant;

// A user signed in with a magic link (minted by the admin API, so no email is sent),
// holding an org with one row in every CRM table.
async function tenant(name: string): Promise<Tenant> {
  const email = `rls-${run}-${name}@example.com`;
  const { data: created, error: createError } = await admin.auth.admin.createUser({ email, email_confirm: true });
  if (createError) throw createError;
  const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: 'magiclink', email });
  if (linkError) throw linkError;
  const { data: auth, error: verifyError } = await createClient(url, publishableKey, noSession).auth.verifyOtp({
    token_hash: link.properties.hashed_token,
    type: 'magiclink',
  });
  if (verifyError || !auth.session) throw verifyError ?? new Error('No session');
  const db = createClient(url, publishableKey, {
    ...noSession,
    global: { headers: { Authorization: `Bearer ${auth.session.access_token}` } },
  });

  const { data: orgId, error: orgError } = await db.rpc('create_org', { org_name: `RLS ${name} ${run}`, org_vertical: 'dental', org_config: {} });
  if (orgError) throw orgError;
  const one = async (table: string, row: Record<string, unknown>) => {
    const { data, error } = await db.from(table).insert({ org_id: orgId, ...row }).select('id').single();
    if (error) throw new Error(`${name} inserting into ${table}: ${error.message}`);
    return data.id as string;
  };
  const contactId = await one('contacts', { name: `Contact ${name}`, phone_e164: '+15550100000' });
  const dealId = await one('deals', { contact_id: contactId, title: `Deal ${name}`, stage: 'booked' });
  await one('activities', { contact_id: contactId, deal_id: dealId, type: 'note', body: { text: 'hi' } });
  await one('calls', { contact_id: contactId, el_conversation_id: `rls_${run}_${name}`, summary: 'Test call' });
  return { db, userId: created.user.id, orgId, contactId, dealId };
}

before(async () => {
  a = await tenant('a');
  b = await tenant('b');
});

after(async () => {
  for (const t of [a, b]) {
    if (!t) continue;
    await admin.from('orgs').delete().eq('id', t.orgId);
    await admin.auth.admin.deleteUser(t.userId);
  }
});

test('each user sees only their own org and membership', async () => {
  for (const [me, other] of [[a, b], [b, a]]) {
    const orgs = await me.db.from('orgs').select('id');
    assert.deepEqual(orgs.data?.map((o) => o.id), [me.orgId]);
    const members = await me.db.from('members').select('org_id');
    assert.deepEqual(members.data?.map((m) => m.org_id), [me.orgId]);
    const theirs = await me.db.from('orgs').select('id').eq('id', other.orgId);
    assert.deepEqual(theirs.data, []);
  }
});

for (const table of CRM_TABLES) {
  test(`${table}: neither org can read, change or add the other's rows`, async () => {
    for (const [me, other] of [[a, b], [b, a]]) {
      const all = await me.db.from(table).select('org_id');
      assert.ifError(all.error);
      assert.ok(all.data!.length > 0, 'sees its own rows');
      assert.ok(all.data!.every((r) => r.org_id === me.orgId), 'sees only its own rows');

      const theirs = await me.db.from(table).select('id').eq('org_id', other.orgId);
      assert.deepEqual(theirs.data, []);

      const updated = await me.db.from(table).update({ org_id: other.orgId }).eq('org_id', other.orgId).select('id');
      assert.deepEqual(updated.data ?? [], [], 'updates nothing of theirs');
      const deleted = await me.db.from(table).delete().eq('org_id', other.orgId).select('id');
      assert.deepEqual(deleted.data ?? [], [], 'deletes nothing of theirs');

      const inserted = await me.db.from(table).insert({ org_id: other.orgId, ...minimalRow(table) });
      assert.ok(inserted.error, 'cannot insert into their org');
    }
    // The other org's rows are all still there.
    for (const t of [a, b]) {
      const { count } = await admin.from(table).select('id', { count: 'exact', head: true }).eq('org_id', t.orgId);
      assert.equal(count, 1);
    }
  });
}

test("rows can't link to another org's contact or deal", async () => {
  const deal = await a.db.from('deals').insert({ org_id: a.orgId, contact_id: b.contactId, title: 'x', stage: 'booked' });
  assert.ok(deal.error, "deal linked to the other org's contact");
  const activity = await a.db.from('activities').insert({ org_id: a.orgId, deal_id: b.dealId, type: 'note' });
  assert.ok(activity.error, "activity linked to the other org's deal");
});

test('owners can rename their org but not change plan, minutes or agent wiring', async () => {
  const renamed = await a.db.from('orgs').update({ name: `RLS a renamed ${run}` }).eq('id', a.orgId).select('id');
  assert.ifError(renamed.error);
  assert.equal(renamed.data?.length, 1);
  for (const change of [{ minutes_purchased: 9999 }, { plan: 'pro' }, { el_agent_id: 'agent_x' }]) {
    const { error } = await a.db.from('orgs').update(change).eq('id', a.orgId);
    assert.ok(error, `blocked: ${Object.keys(change)[0]}`);
  }
});

test('a signed-out client reads nothing and cannot create orgs', async () => {
  const anon = createClient(url, publishableKey, noSession);
  for (const table of ALL_TABLES) {
    const { data, error } = await anon.from(table).select('*').limit(1);
    assert.ok(error || data?.length === 0, `${table} is closed to signed-out visitors`);
  }
  const { error } = await anon.rpc('create_org', { org_name: 'x', org_vertical: 'dental', org_config: {} });
  assert.ok(error);
});

function minimalRow(table: string): Record<string, unknown> {
  if (table === 'deals') return { title: 'intruder', stage: 'booked' };
  if (table === 'activities') return { type: 'note' };
  if (table === 'calls') return { el_conversation_id: `rls_${run}_intruder` };
  return { name: 'intruder' };
}
