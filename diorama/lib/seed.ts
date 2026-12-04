// Turns a vertical's demo day into CRM rows for one org, and writes them.
// Used when an org is created with sample data, and by `npm run seed`.

import type { SupabaseClient } from '@supabase/supabase-js';
import { verticals, type Vertical } from '../verticals/index.ts';
import { addDays, localDay, zonedTime } from './time.ts';

type Org = { id: string; name: string; vertical: string; timezone: string };
type Row = Record<string, unknown>;
export type DemoRows = { contacts: Row[]; deals: Row[]; calls: Row[]; activities: Row[] };

// The rows for one org, with times relative to `now` in the org's time zone.
// Ids are made here so rows can point at each other before anything is inserted.
export function buildDay(v: Vertical, org: Org, now = new Date()): DemoRows {
  const { demo } = v;
  const today = localDay(org.timezone, now);
  const at = (day: number, time: string) => zonedTime(addDays(today, day), time, org.timezone);
  const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000);
  const named = (text: string) => text.replaceAll('{{business_name}}', org.name);

  const contacts = demo.contacts.map((c) => ({
    id: crypto.randomUUID(),
    org_id: org.id,
    name: c.name,
    phone_e164: c.phone,
    email: c.email ?? null,
    address: c.address ?? null,
    tags: c.tags ?? [],
    custom: c.custom ?? {},
  }));
  const contact = (name: string) => {
    const found = contacts.find((c) => c.name === name);
    if (!found) throw new Error(`${v.id} demo: no contact named "${name}"`);
    return found;
  };

  const activities: Row[] = [];
  const activity = (contactId: string | null, dealId: string | null, type: string, body: Row, when: Date) =>
    activities.push({
      id: crypto.randomUUID(),
      org_id: org.id,
      contact_id: contactId,
      deal_id: dealId,
      type,
      body,
      created_at: when.toISOString(),
    });

  const deals = demo.deals.map((d) => {
    const service = v.services.find((s) => s.id === d.service);
    const start = d.time ? at(d.day ?? 0, d.time) : null;
    const ended = start !== null && start.getTime() + (service?.minutes ?? 60) * 60_000 < now.getTime();
    const row = {
      id: crypto.randomUUID(),
      org_id: org.id,
      contact_id: contact(d.contact).id,
      title: d.title ?? service?.name ?? v.terms.deal,
      stage: d.after && ended ? d.after : d.stage,
      service_id: d.service,
      value_cents: d.value_cents ?? service?.price_cents ?? null,
      scheduled_at: start?.toISOString() ?? null,
      station: d.station ?? null,
      status: d.status ?? (start ? 'confirmed' : 'requested'),
    };
    if (d.moved) activity(row.contact_id, row.id, 'stage_change', { from: d.moved.from, to: d.stage }, ago(d.moved.ago));
    return row;
  });

  const calls = demo.calls.map((c) => {
    const caller = c.contact ? contact(c.contact) : null;
    const started = ago(c.ago);
    const ended = new Date(started.getTime() + c.secs * 1000);
    const row = {
      id: crypto.randomUUID(),
      org_id: org.id,
      contact_id: caller?.id ?? null,
      el_conversation_id: `demo_${crypto.randomUUID()}`,
      from_e164: caller?.phone_e164 ?? c.from ?? null,
      started_at: started.toISOString(),
      duration_sec: c.secs,
      outcome: c.outcome,
      summary: named(c.summary),
      data: {
        caller_name: c.contact ?? null,
        reason: c.reason,
        service: c.service ?? null,
        urgency: c.urgency,
        preferred_time: c.preferred_time ?? null,
        postal_code: c.postal_code ?? null,
        outcome: c.outcome,
      },
      transcript: c.transcript.map(([role, message], i) => ({
        role,
        message: named(message),
        time_in_call_secs: Math.round((i * c.secs) / c.transcript.length),
      })),
    };
    const callerId = caller?.id ?? null;
    activity(callerId, null, 'call', { call_id: row.id, outcome: c.outcome, summary: row.summary }, ended);
    if (c.outcome === 'booked' && caller) {
      const deal = deals.find((d) => d.contact_id === caller.id);
      activity(callerId, deal?.id ?? null, 'booking_request', { call_id: row.id, service_id: c.service ?? null, start: deal?.scheduled_at ?? null }, ended);
    }
    if (c.outcome === 'message') {
      activity(callerId, null, 'message', { call_id: row.id, message: c.message ?? c.summary, callback_window: c.callback ?? null }, ended);
    }
    return row;
  });

  for (const n of demo.notes) activity(contact(n.contact).id, null, 'note', { text: n.text }, ago(n.ago));

  return { contacts, deals, calls, activities };
}

// Replaces the org's contacts, deals, calls and activities with the demo day.
// Works with the signed-in user's client (row-level security applies) or the admin client.
export async function seedOrg(db: SupabaseClient, org: Org) {
  const v = verticals[org.vertical];
  if (!v) throw new Error(`Unknown vertical "${org.vertical}"`);
  for (const table of ['activities', 'calls', 'deals', 'contacts']) {
    const { error } = await db.from(table).delete().eq('org_id', org.id);
    if (error) throw new Error(`Clearing ${table}: ${error.message}`);
  }
  const rows = buildDay(v, org);
  for (const table of ['contacts', 'deals', 'calls', 'activities'] as const) {
    const { error } = await db.from(table).insert(rows[table]);
    if (error) throw new Error(`Seeding ${table}: ${error.message}`);
  }
  return { contacts: rows.contacts.length, deals: rows.deals.length, calls: rows.calls.length, activities: rows.activities.length };
}
