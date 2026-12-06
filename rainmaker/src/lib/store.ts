import "server-only";
import { promises as fs, constants as fsConstants } from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import postgres from "postgres";
import type { AgentRun, Db } from "./types";
import { briefOf, briefUsable, type Brief } from "./brief";
import { removeDemoData } from "./fresh";
import { getNiche } from "./niches";
import { cleanGoogleLead } from "./prospecting/own-site";
import { seedDb } from "./seed";
import { upgradeMailState } from "./mail/types";
import { casUpdate, compactRun, type Backend } from "./store-core";

// Two storage backends behind one API:
//  - Postgres when DATABASE_URL (or POSTGRES_URL) is set. Use this for any
//    cloud host, especially serverless ones like Vercel: data is shared by
//    every server instance and survives restarts.
//  - A JSON file otherwise (./.data/db.json or DATA_DIR), for local use and
//    single-server hosting.
// Every write is a compare-and-set, so concurrent writers never clobber
// each other. Agent runs are stored separately because they change often.

export function newId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}${randomBytes(4).toString("hex")}`;
}

/**
 * Older versions saved Google's name, phone and rating with a lead. Google's
 * terms allow its ID only, so a saved document that still holds more is cut
 * down when it's read, and written straight back (see each backend's load).
 */
function holdsGoogleExtras(raw: Partial<Db>): boolean {
  return (raw.leads ?? []).some((l) => l.source === "google_places" && !l.googleClean);
}

function migrate(raw: Partial<Db>): Db {
  const db = upgrade(raw);
  // No demo data, ever: drop the sample workspace older versions created.
  removeDemoData(db);
  if (holdsGoogleExtras(db)) db.leads = db.leads.map((l) => cleanGoogleLead(l, getNiche(l.niche)));
  return db;
}

function upgrade(raw: Partial<Db>): Db {
  const base = seedDb();
  const payments = raw.payments;
  const autopilot = raw.autopilot;
  return {
    ...base,
    ...raw,
    profile: { ...base.profile, ...(raw.profile ?? {}) },
    managed: { agents: {}, ...(raw.managed ?? {}) },
    leads: raw.leads ?? [],
    drafts: raw.drafts ?? [],
    campaigns: raw.campaigns ?? [],
    tasks: raw.tasks ?? [],
    runs: raw.runs ?? [],
    activity: raw.activity ?? [],
    stopRequests: raw.stopRequests ?? [],
    orders: raw.orders ?? [],
    store: { ...base.store, ...(raw.store ?? {}), prices: { ...(raw.store?.prices ?? {}) } },
    payments: {
      stripe: { ...(payments?.stripe ?? {}) },
      paypal: { products: {}, plans: {}, ...(payments?.paypal ?? {}) },
      seenEvents: payments?.seenEvents ?? [],
    },
    mail: upgradeMailState(raw.mail),
    autopilot: {
      ...base.autopilot,
      ...(autopilot ?? {}),
      config: { ...base.autopilot.config, ...(autopilot?.config ?? {}) },
      sent: autopilot?.sent ?? base.autopilot.sent,
      runs: autopilot?.runs ?? [],
    },
    version: 1,
  };
}

// ── File backend ──────────────────────────────────────────────

function fileBackend(): Backend {
  let dir: string | null = null;
  let persistent = true;
  let cache: Db | null = null;
  let version = 0;
  let loading: Promise<void> | null = null;
  let writes: Promise<unknown> = Promise.resolve();

  async function resolveDir(): Promise<string> {
    if (dir) return dir;
    const preferred = process.env.DATA_DIR || path.join(process.cwd(), ".data");
    try {
      await fs.mkdir(preferred, { recursive: true });
      await fs.access(preferred, fsConstants.W_OK);
      dir = preferred;
    } catch {
      // Read-only filesystem (serverless): keep working in the temp dir, but
      // flag it so the app can warn that data won't last.
      dir = path.join(os.tmpdir(), "rainmaker-data");
      persistent = false;
      await fs.mkdir(dir, { recursive: true });
    }
    return dir;
  }

  function persist(snapshot: string) {
    writes = writes
      .then(async () => {
        const file = path.join(await resolveDir(), "db.json");
        const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
        await fs.writeFile(tmp, snapshot);
        await fs.rename(tmp, file);
      })
      .catch((err) => console.error("[rainmaker] could not save data", err));
    return writes;
  }

  async function init() {
    const file = path.join(await resolveDir(), "db.json");
    try {
      const raw = JSON.parse(await fs.readFile(file, "utf8")) as Partial<Db>;
      cache = migrate(raw);
      // A run that was live when the server stopped can't resume.
      cache.runs = cache.runs.map((r) =>
        r.status === "running" || r.status === "waiting" ? { ...r, status: "stopped" as const, error: r.error ?? "Server restarted during this run" } : r
      );
      // Gone from the saved file too, not only from memory.
      if (holdsGoogleExtras(raw)) await persist(JSON.stringify(cache));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
        await fs.copyFile(file, `${file}.corrupt-${Date.now()}`).catch(() => {});
      }
      cache = seedDb();
      await persist(JSON.stringify(cache));
    }
    version = 1;
  }

  const self: Backend = {
    kind: "file",
    get label() {
      return dir ? path.join(dir, "db.json") : "./.data/db.json";
    },
    get persistent() {
      return persistent;
    },
    async load() {
      if (!cache) await (loading ??= init());
      return { db: structuredClone(cache!), version };
    },
    async save(db, v) {
      if (v !== version) return null;
      cache = db;
      version += 1;
      void persist(JSON.stringify(db));
      return version;
    },
    async brief() {
      if (!cache) await (loading ??= init());
      return structuredClone(briefOf(cache!));
    },
    async getRun(id) {
      const { db } = await self.load();
      return db.runs.find((r) => r.id === id);
    },
    async putRun(run) {
      const c = compactRun(run);
      await casUpdate(self, (db) => {
        const i = db.runs.findIndex((r) => r.id === c.id);
        if (i >= 0) db.runs[i] = c;
        else db.runs.unshift(c);
      });
    },
    async listRuns(limit) {
      const { db } = await self.load();
      return db.runs.slice(0, limit);
    },
  };
  return self;
}

// ── Postgres backend ──────────────────────────────────────────

/** jsonb comes back parsed; older or hand-edited rows may hold a JSON string. */
function parseJson<T>(v: unknown): T {
  return (typeof v === "string" ? JSON.parse(v) : v) as T;
}

function pgBackend(url: string): Backend {
  const sql = postgres(url, { max: 3, idle_timeout: 20, connect_timeout: 15, prepare: false, onnotice: () => {} });
  // Let the driver encode jsonb parameters (a string + ::jsonb cast gets
  // double-encoded into a JSON string).
  const json = (v: unknown) => sql.json(JSON.parse(JSON.stringify(v)) as postgres.JSONValue);
  let ready: Promise<void> | null = null;
  // The document as this server last read or wrote it. Reading it again asks
  // the database only whether it has changed since, and fetches it only when
  // it has: a hosted database counts every byte it sends against a monthly
  // allowance, and the document is read on every page and before every write.
  // The stamp is the moment of the last write; with it, a database put back
  // from a backup can't pass for the copy kept here just because it counted
  // back up to the same version.
  let kept: { version: number; stamp: string; text: string } | null = null;
  let host = "database";
  try {
    host = new URL(url).hostname;
  } catch {
    /* keep the generic label */
  }

  type DocRow = { version: string; stamp: string; data: Partial<Db> | null };
  /** One line, starting "select version, ": the tests count these in the database's log. */
  const readDoc = (have: { version: number; stamp: string } | null) =>
    sql<DocRow[]>`select version, (extract(epoch from updated_at) * 1000000)::bigint::text as stamp, case when version = ${have?.version ?? -1} and (extract(epoch from updated_at) * 1000000)::bigint::text = ${have?.stamp ?? ""} then null else data end as data from rainmaker_store where id = 'main'`;
  /** Save if nobody else has since `version`; keeps what was written as the copy to compare against. */
  async function writeDoc(db: Db, version: number): Promise<number | null> {
    // Runs live in their own table; never store them in the main document.
    const text = JSON.stringify({ ...db, runs: [] });
    const rows = await sql<{ version: string; stamp: string }[]>`
      update rainmaker_store set data = ${sql.json(JSON.parse(text) as postgres.JSONValue)}, brief = ${json(briefOf(db))}, version = version + 1, updated_at = clock_timestamp()
      where id = 'main' and version = ${version} returning version, (extract(epoch from updated_at) * 1000000)::bigint::text as stamp`;
    if (!rows.length) return null;
    kept = { version: Number(rows[0].version), stamp: rows[0].stamp, text };
    return kept.version;
  }

  function init() {
    ready ??= (async () => {
      await sql`create table if not exists rainmaker_store (id text primary key, version bigint not null, data jsonb not null, updated_at timestamptz not null default now())`;
      // The brief: a small summary kept beside the document (lib/brief.ts).
      await sql`alter table rainmaker_store add column if not exists brief jsonb`;
      await sql`create table if not exists rainmaker_runs (id text primary key, started_at timestamptz not null, data jsonb not null, updated_at timestamptz not null default now())`;
      await sql`create index if not exists rainmaker_runs_started on rainmaker_runs (started_at desc)`;
    })().catch((err) => {
      ready = null;
      throw err;
    });
    return ready;
  }

  const self: Backend = {
    kind: "postgres",
    label: `Postgres (${host})`,
    persistent: true,
    async load() {
      await init();
      const have = kept;
      let rows = await readDoc(have);
      if (!rows.length) {
        const seed = seedDb();
        await sql`insert into rainmaker_store (id, version, data, brief) values ('main', 1, ${json({ ...seed, runs: [] })}, ${json(briefOf(seed))}) on conflict (id) do nothing`;
        rows = await readDoc(null);
      }
      const row = rows[0];
      // Unchanged since this server last had it: the database sent no document, and the copy kept here is it.
      if (row.data === null && have) return { db: JSON.parse(have.text) as Db, version: have.version };
      const raw = parseJson<Partial<Db>>(row.data);
      const db = migrate(raw);
      db.runs = [];
      const version = Number(row.version);
      if (holdsGoogleExtras(raw)) {
        // Gone from the saved document too, not only from this read. If another writer got in first, the next read does it.
        const next = await writeDoc(db, version);
        if (next !== null) return { db, version: next };
      }
      kept = { version, stamp: row.stamp, text: JSON.stringify(db) };
      return { db, version };
    },
    save: writeDoc,
    async brief() {
      await init();
      const rows = await sql<{ brief: unknown }[]>`select brief from rainmaker_store where id = 'main'`;
      const saved = rows[0]?.brief ? parseJson<unknown>(rows[0].brief) : undefined;
      if (briefUsable(saved)) return saved;
      // Saved before the brief existed, or by older code: work it out from the whole document once, and keep it.
      const { db, version } = await self.load();
      const brief = briefOf(db);
      await sql`update rainmaker_store set brief = ${json(brief)} where id = 'main' and version = ${version}`;
      return brief;
    },
    async getRun(id) {
      await init();
      const rows = await sql<{ data: AgentRun }[]>`select data from rainmaker_runs where id = ${id}`;
      return rows[0] ? parseJson<AgentRun>(rows[0].data) : undefined;
    },
    async putRun(run) {
      await init();
      const c = compactRun(run);
      await sql`
        insert into rainmaker_runs (id, started_at, data) values (${c.id}, ${c.startedAt}, ${json(c)})
        on conflict (id) do update set data = excluded.data, updated_at = now()`;
      if (c.events.length <= 2) {
        // New run: keep the table to the latest 100.
        await sql`delete from rainmaker_runs where id in (select id from rainmaker_runs order by started_at desc offset 100)`;
      }
    },
    async listRuns(limit) {
      await init();
      const rows = await sql<{ data: AgentRun }[]>`select data from rainmaker_runs order by started_at desc limit ${limit}`;
      return rows.map((r) => parseJson<AgentRun>(r.data));
    },
  };
  return self;
}

// ── Public API ────────────────────────────────────────────────

type State = { backend: Backend | null; chain: Promise<unknown>; cached: { db: Db; at: number } | null; brief?: { value: Brief; at: number } | null };
const g = globalThis as { __rmStore2?: State };
const state: State = (g.__rmStore2 ??= { backend: null, chain: Promise.resolve(), cached: null });

export function databaseUrl(): string | undefined {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  return url && /^postgres(ql)?:\/\//.test(url) ? url : undefined;
}

function backend(): Backend {
  if (!state.backend) {
    const url = databaseUrl();
    state.backend = url ? pgBackend(url) : fileBackend();
  }
  return state.backend;
}

/** A snapshot of the database. Mutating it changes nothing; use update(). */
export async function readDb(): Promise<Db> {
  const b = backend();
  // Postgres: reuse a read for a moment so one page render doesn't query
  // several times. Writes on this instance refresh it immediately.
  if (b.kind === "postgres" && state.cached && Date.now() - state.cached.at < 1000) return structuredClone(state.cached.db);
  const { db } = await b.load();
  if (b.kind === "postgres") state.cached = { db, at: Date.now() };
  return structuredClone(db);
}

/**
 * The few facts frequent checks need (is Gmail connected, what's switched
 * on), without loading the whole document. See lib/brief.ts.
 */
export async function readBrief(): Promise<Brief> {
  const b = backend();
  if (b.kind === "postgres" && state.brief && Date.now() - state.brief.at < 1000) return structuredClone(state.brief.value);
  const value = b.brief ? await b.brief() : briefOf((await b.load()).db);
  if (b.kind === "postgres") state.brief = { value, at: Date.now() };
  return structuredClone(value);
}

/** Run fn against the latest data and save. fn may re-run on a conflict. */
export function update<T>(fn: (db: Db) => T | Promise<T>): Promise<T> {
  const run = state.chain.then(async () => {
    const out = await casUpdate(backend(), fn);
    if (backend().kind === "postgres") {
      state.cached = { db: out.db, at: Date.now() };
      state.brief = { value: briefOf(out.db), at: Date.now() };
    }
    return out.result;
  });
  state.chain = run.catch(() => undefined);
  return run;
}

export async function getStoredRun(id: string): Promise<AgentRun | undefined> {
  return backend().getRun(id);
}

export async function putStoredRun(run: AgentRun): Promise<void> {
  await backend().putRun(run);
}

export async function listStoredRuns(limit = 40): Promise<AgentRun[]> {
  return backend().listRuns(limit);
}

export async function storageInfo(): Promise<{ kind: "file" | "postgres"; label: string; persistent: boolean }> {
  const b = backend();
  await b.load();
  return { kind: b.kind, label: b.label, persistent: b.persistent };
}
