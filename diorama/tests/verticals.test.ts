// Checks every vertical file hangs together and its demo day builds linked rows.
// Run: npm test

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verticals } from '../verticals/index.ts';
import { buildDay } from '../lib/seed.ts';
import { dayBounds, localDay, zonedTime } from '../lib/time.ts';

const DATA_COLLECTION = ['caller_name', 'reason', 'service', 'urgency', 'preferred_time', 'postal_code', 'outcome'];

for (const v of Object.values(verticals)) {
  test(`${v.id}: config is consistent`, () => {
    const stages = v.stages.map((s) => s.id);
    const services = v.services.map((s) => s.id);
    assert.equal(new Set(stages).size, stages.length, 'stage ids are unique');
    assert.equal(new Set(services).size, services.length, 'service ids are unique');
    assert.ok(stages.includes('requested'), 'has a "requested" stage for booking requests');
    assert.ok(v.scene.areas.some((a) => a.id === 'front_desk'), 'has a front_desk area');
    for (const a of v.scene.areas) assert.ok(a.bullets.length >= 3 && a.bullets.length <= 4, `${a.id} has 3 or 4 bullets`);
    assert.deepEqual(v.agent.dataCollection.map((d) => d.id), DATA_COLLECTION);
    for (const h of Object.values(v.hours)) if (h) assert.ok(h.open < h.close, 'opens before it closes');

    const names = v.demo.contacts.map((c) => c.name);
    const phones = v.demo.contacts.map((c) => c.phone);
    assert.equal(new Set(names).size, names.length, 'contact names are unique');
    assert.equal(new Set(phones).size, phones.length, 'phones are unique');
    for (const p of phones) assert.match(p, /^\+1\d{3}55501\d\d$/, `${p} is a fictional 555-01xx number`);
    for (const d of v.demo.deals) {
      assert.ok(names.includes(d.contact), `deal contact ${d.contact} exists`);
      assert.ok(services.includes(d.service), `service ${d.service} exists`);
      for (const s of [d.stage, d.after, d.moved?.from]) if (s) assert.ok(stages.includes(s), `stage ${s} exists`);
      if (d.station) assert.ok(d.station >= 1 && d.station <= v.scene.stations, `station ${d.station} is in range`);
    }
    for (const c of v.demo.calls) {
      if (c.contact) assert.ok(names.includes(c.contact), `call contact ${c.contact} exists`);
      else assert.ok(c.from, 'unknown callers have a from number');
      if (c.service) assert.ok(services.includes(c.service), `call service ${c.service} exists`);
    }
  });

  test(`${v.id}: demo day builds linked rows`, () => {
    const org = { id: crypto.randomUUID(), name: 'Test Business', vertical: v.id, timezone: 'America/Toronto' };
    const rows = buildDay(v, org, new Date('2026-12-04T15:00:00Z')); // 10 am in Toronto
    const contactIds = new Set(rows.contacts.map((c) => c.id));
    const dealIds = new Set(rows.deals.map((d) => d.id));
    for (const table of Object.values(rows)) for (const row of table) assert.equal(row.org_id, org.id);
    for (const d of rows.deals) assert.ok(contactIds.has(d.contact_id));
    for (const a of rows.activities) {
      assert.ok(a.contact_id === null || contactIds.has(a.contact_id));
      assert.ok(a.deal_id === null || dealIds.has(a.deal_id));
    }
    assert.doesNotMatch(JSON.stringify(rows), /\{\{business_name\}\}/);
    assert.match(JSON.stringify(rows.calls), /Test Business/);
  });
}

test('appointments that have ended move to their after stage', () => {
  const v = verticals.dental;
  const org = { id: 'x', name: 'X', vertical: 'dental', timezone: 'America/Toronto' };
  const morning = buildDay(v, org, new Date('2026-12-04T12:00:00Z')); // 7 am
  const evening = buildDay(v, org, new Date('2026-12-04T23:00:00Z')); // 6 pm
  const seen = (rows: typeof morning) => rows.deals.filter((d) => d.stage === 'seen').length;
  assert.equal(seen(morning), 2); // only yesterday's
  assert.equal(seen(evening), 2 + v.demo.deals.filter((d) => d.after && d.day === 0).length);
});

test('time zone helpers handle Toronto, including clock changes', () => {
  assert.equal(zonedTime('2026-12-04', '09:00', 'America/Toronto').toISOString(), '2026-12-04T14:00:00.000Z');
  assert.equal(zonedTime('2026-07-04', '09:00', 'America/Toronto').toISOString(), '2026-07-04T13:00:00.000Z');
  assert.equal(zonedTime('2026-03-08', '12:00', 'America/Toronto').toISOString(), '2026-03-08T16:00:00.000Z');
  assert.equal(localDay('America/Toronto', new Date('2026-12-05T03:00:00Z')), '2026-12-04');
  const [start, end] = dayBounds('2026-11-01', 'America/Toronto'); // clocks go back: a 25-hour day
  assert.equal(end.getTime() - start.getTime(), 25 * 3600_000);
});
