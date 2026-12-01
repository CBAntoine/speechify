import "server-only";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import postgres from "postgres";
import { databaseUrl } from "./store";
import type { VisitRow } from "./world/feed";

// Anonymous store-visit counts, for the visitor numbers in "HQ in 3D".
// Each open store tab has a random id that lives only for that tab; we keep
// when it first appeared and when it last checked in, for three days.
// No cookies, no IP addresses, nothing that says who anyone is. Kept in its
// own small table (or file) so a visit never rewrites the main database.

const KEEP_MS = 3 * 86_400_000;
type State = { sql?: postgres.Sql; ready?: Promise<void>; file?: string; writes: number };
const g = globalThis as { __rmVisits?: State };
const state: State = (g.__rmVisits ??= { writes: 0 });

function pg(): postgres.Sql | undefined {
  const url = databaseUrl();
  if (!url) return undefined;
  state.sql ??= postgres(url, { max: 2, idle_timeout: 20, connect_timeout: 15, prepare: false, onnotice: () => {} });
  state.ready ??= state.sql`create table if not exists rainmaker_visits (visitor text primary key, first_seen timestamptz not null default now(), seen timestamptz not null default now())`
    .then(() => undefined)
    .catch((err) => {
      state.ready = undefined;
      throw err;
    });
  return state.sql;
}

async function file(): Promise<string> {
  if (state.file) return state.file;
  const preferred = process.env.DATA_DIR || path.join(process.cwd(), ".data");
  try {
    await fs.mkdir(preferred, { recursive: true });
    state.file = path.join(preferred, "visits.json");
  } catch {
    const dir = path.join(os.tmpdir(), "rainmaker-data");
    await fs.mkdir(dir, { recursive: true });
    state.file = path.join(dir, "visits.json");
  }
  return state.file;
}

async function readFile(): Promise<Record<string, VisitRow>> {
  try {
    return JSON.parse(await fs.readFile(await file(), "utf8")) as Record<string, VisitRow>;
  } catch {
    return {};
  }
}

/** A store tab checked in: remember it, and forget visits older than three days now and then. */
export async function recordVisit(visitor: string, now = Date.now()): Promise<void> {
  const tidy = ++state.writes % 40 === 1;
  const sql = pg();
  if (sql) {
    await state.ready;
    await sql`insert into rainmaker_visits (visitor) values (${visitor}) on conflict (visitor) do update set seen = now()`;
    if (tidy) await sql`delete from rainmaker_visits where seen < now() - interval '3 days'`;
    return;
  }
  const all = await readFile();
  all[visitor] = { first: all[visitor]?.first ?? now, seen: now };
  if (tidy) for (const [id, v] of Object.entries(all)) if (v.seen < now - KEEP_MS) delete all[id];
  await fs.writeFile(await file(), JSON.stringify(all));
}

/** Visits seen in the last two days. */
export async function recentVisits(now = Date.now()): Promise<VisitRow[]> {
  const sql = pg();
  if (sql) {
    await state.ready;
    const rows = await sql<{ first_seen: Date; seen: Date }[]>`select first_seen, seen from rainmaker_visits where seen > now() - interval '2 days' order by seen desc limit 20000`;
    return rows.map((r) => ({ first: r.first_seen.getTime(), seen: r.seen.getTime() }));
  }
  return Object.values(await readFile()).filter((v) => v.seen > now - 2 * 86_400_000);
}
