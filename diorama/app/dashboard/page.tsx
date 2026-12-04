import Link from 'next/link';
import { signOut, switchOrg } from '../actions';
import { requireOrg } from '@/lib/supabase';
import { addDays, dayBounds, formatDay, formatTime, localDay } from '@/lib/time.ts';

// Phase 0 home: proves the org, its vertical and its data are wired up.
// The 3D overview replaces this page in Phase 2; the CRM screens come in Phase 1.

type TodayDeal = { id: string; title: string; stage: string; status: string; scheduled_at: string; station: number | null; service_id: string | null; contact: { name: string } | null };
type RecentCall = { id: string; started_at: string; outcome: string | null; summary: string | null; from_e164: string | null; contact: { name: string } | null };

const OUTCOME_STYLES: Record<string, string> = {
  booked: 'bg-emerald-100 text-emerald-800',
  lead: 'bg-sky-100 text-sky-800',
  message: 'bg-amber-100 text-amber-800',
  transferred: 'bg-violet-100 text-violet-800',
  spam: 'bg-rose-100 text-rose-800',
};

export default async function Dashboard() {
  const { db, user, org, orgs } = await requireOrg();
  const { config, timezone: tz } = org;
  const today = localDay(tz);
  const [start, end] = dayBounds(today, tz);
  const [yesterday] = dayBounds(addDays(today, -1), tz);

  const [todayRes, stagesRes, callsRes, contactsRes] = await Promise.all([
    db
      .from('deals')
      .select('id, title, stage, status, scheduled_at, station, service_id, contact:contacts(name)')
      .eq('org_id', org.id)
      .gte('scheduled_at', start.toISOString())
      .lt('scheduled_at', end.toISOString())
      .order('scheduled_at'),
    db.from('deals').select('stage').eq('org_id', org.id),
    db
      .from('calls')
      .select('id, started_at, outcome, summary, from_e164, contact:contacts(name)')
      .eq('org_id', org.id)
      .gte('started_at', yesterday.toISOString())
      .order('started_at', { ascending: false })
      .limit(20),
    db.from('contacts').select('id', { count: 'exact', head: true }).eq('org_id', org.id),
  ]);
  const failed = [todayRes, stagesRes, callsRes, contactsRes].find((r) => r.error);
  if (failed?.error) throw new Error(failed.error.message);

  const todayDeals = (todayRes.data ?? []) as unknown as TodayDeal[];
  const calls = (callsRes.data ?? []) as unknown as RecentCall[];
  const stageCounts = new Map<string, number>();
  for (const d of stagesRes.data ?? []) stageCounts.set(d.stage, (stageCounts.get(d.stage) ?? 0) + 1);

  const now = Date.now();
  const minutesFor = (serviceId: string | null) => config.services.find((s) => s.id === serviceId)?.minutes ?? 60;
  const isNow = (d: TodayDeal) => {
    const begins = new Date(d.scheduled_at).getTime();
    return begins <= now && now < begins + minutesFor(d.service_id) * 60_000;
  };
  const stageLabel = (id: string) => config.stages.find((s) => s.id === id)?.label ?? id;
  const whenCalled = (at: string) => (localDay(tz, new Date(at)) === today ? formatTime(at, tz) : `Yesterday, ${formatTime(at, tz)}`);

  return (
    <main className="mx-auto max-w-md px-5 pb-16 pt-6">
      <header className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold leading-tight">{org.name}</h1>
          <p className="text-sm text-slate-500">{config.label}</p>
        </div>
        {/* key: a fresh, closed menu after switching business */}
        <details key={org.id} className="relative">
          <summary className="cursor-pointer list-none rounded-full bg-white px-3 py-1.5 text-sm font-medium shadow-sm ring-1 ring-slate-200">
            Menu
          </summary>
          <div className="absolute right-0 z-10 mt-2 w-60 rounded-2xl bg-white p-2 text-sm shadow-lg ring-1 ring-slate-200">
            {orgs.length > 1 &&
              orgs.map((o) => (
                <form key={o.id} action={switchOrg}>
                  <input type="hidden" name="org" value={o.id} />
                  <button className={`w-full rounded-lg px-3 py-2 text-left hover:bg-slate-100 ${o.id === org.id ? 'font-semibold' : ''}`}>
                    {o.name}
                    <span className="block text-xs font-normal text-slate-500">{o.config.label}</span>
                  </button>
                </form>
              ))}
            <Link href="/onboarding" className="block rounded-lg px-3 py-2 hover:bg-slate-100">
              Add a business
            </Link>
            <form action={signOut}>
              <button className="w-full rounded-lg px-3 py-2 text-left text-slate-600 hover:bg-slate-100">
                Sign out <span className="block text-xs text-slate-400">{user.email}</span>
              </button>
            </form>
          </div>
        </details>
      </header>

      <section className="mt-6">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-500">Today · {formatDay(start, tz)}</h2>
        {todayDeals.length === 0 ? (
          <p className="mt-3 text-slate-500">No {config.terms.deals.toLowerCase()} today.</p>
        ) : (
          <ul className="mt-3 flex flex-col gap-2">
            {todayDeals.map((d) => (
              <li key={d.id} className={`flex gap-3 rounded-2xl bg-white p-3 shadow-sm ring-1 ${isNow(d) ? 'ring-2 ring-amber-400' : 'ring-slate-200'}`}>
                <span className="w-20 shrink-0 text-sm font-semibold tabular-nums">{formatTime(d.scheduled_at, tz)}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{d.contact?.name ?? 'Unknown'}</span>
                  <span className="block truncate text-sm text-slate-500">{d.title}</span>
                </span>
                <span className="shrink-0 self-center text-right text-xs text-slate-500">
                  {d.station ? `${config.scene.stationLabel} ${d.station}` : stageLabel(d.stage)}
                  {isNow(d) && <span className="block font-semibold text-amber-600">Now</span>}
                  {d.status === 'requested' && <span className="block font-semibold text-sky-700">Unconfirmed</span>}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-8">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-500">Calls since yesterday</h2>
        {calls.length === 0 ? (
          <p className="mt-3 text-slate-500">No calls yet.</p>
        ) : (
          <ul className="mt-3 flex flex-col gap-2">
            {calls.map((c) => (
              <li key={c.id} className="rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200">
                <div className="flex items-center gap-2">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${OUTCOME_STYLES[c.outcome ?? ''] ?? 'bg-slate-100 text-slate-700'}`}>
                    {c.outcome ?? 'other'}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-medium">{c.contact?.name ?? c.from_e164 ?? 'Unknown caller'}</span>
                  <span className="shrink-0 text-xs text-slate-500">{whenCalled(c.started_at)}</span>
                </div>
                {c.summary && <p className="mt-1.5 line-clamp-2 text-sm text-slate-600">{c.summary}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-8">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-500">{config.terms.deals} by stage</h2>
        <div className="mt-3 grid grid-cols-2 gap-2">
          {config.stages.map((s) => (
            <div key={s.id} className="rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200">
              <p className="text-2xl font-bold tabular-nums">{stageCounts.get(s.id) ?? 0}</p>
              <p className="text-sm text-slate-500">{s.label}</p>
            </div>
          ))}
        </div>
        <p className="mt-4 text-sm text-slate-500">
          {contactsRes.count ?? 0} {(contactsRes.count === 1 ? config.terms.contact : config.terms.contacts).toLowerCase()}
        </p>
      </section>
    </main>
  );
}
