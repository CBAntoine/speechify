import "server-only";
import { promises as fs, constants as fsConstants } from "node:fs";
import os from "node:os";
import path from "node:path";
import postgres from "postgres";
import { databaseUrl } from "./store";

// Records that pile up (each email, contact, reply thread, event), one row
// each, so the main document stays small and a busy day of email doesn't
// rewrite it again and again. Postgres when DATABASE_URL is set, otherwise a
// JSON file next to db.json. Every record has a kind, an id, a time it
// sorts by, and its data.

export interface RecQuery {
  /** Top-level fields that must equal these values. */
  match?: Record<string, string | number | boolean>;
  /** A top-level field compared as text, e.g. { field: "sentAt", gte: "2026-12-01T00:00:00Z" }. */
  range?: { field: string; gte?: string; lte?: string };
  /** Only records whose time is before this (for paging). */
  before?: string;
  limit?: number;
  order?: "desc" | "asc";
}

type Row = { at: string; v: number; data: unknown };

interface RecBackend {
  get(kind: string, id: string): Promise<{ data: unknown; v: number } | undefined>;
  /** Insert or replace. */
  put(kind: string, id: string, data: unknown, at: string): Promise<void>;
  /** Write if the version is still `v` (0: only if it doesn't exist yet). */
  cas(kind: string, id: string, data: unknown, at: string, v: number): Promise<boolean>;
  list(kind: string, q: RecQuery): Promise<unknown[]>;
  count(kind: string, q: RecQuery): Promise<number>;
  remove(kind: string, id: string): Promise<void>;
  prune(kind: string, keep: number): Promise<number>;
}

const FIELD = /^[A-Za-z][A-Za-z0-9_]{0,40}$/;

function matches(data: unknown, q: RecQuery): boolean {
  const d = (data ?? {}) as Record<string, unknown>;
  if (q.match && !Object.entries(q.match).every(([k, v]) => d[k] === v)) return false;
  if (q.range) {
    const raw = d[q.range.field];
    if (raw === undefined || raw === null) return false;
    const val = String(raw);
    if (q.range.gte !== undefined && val < q.range.gte) return false;
    if (q.range.lte !== undefined && val > q.range.lte) return false;
  }
  return true;
}

// ── File backend ──────────────────────────────────────────────

function fileBackend(): RecBackend {
  let file: string | null = null;
  let cache: Record<string, Record<string, Row>> | null = null;
  let loading: Promise<void> | null = null;
  let writes: Promise<unknown> = Promise.resolve();

  async function resolveFile(): Promise<string> {
    if (file) return file;
    const preferred = process.env.DATA_DIR || path.join(process.cwd(), ".data");
    try {
      await fs.mkdir(preferred, { recursive: true });
      await fs.access(preferred, fsConstants.W_OK);
      file = path.join(preferred, "records.json");
    } catch {
      const dir = path.join(os.tmpdir(), "rainmaker-data");
      await fs.mkdir(dir, { recursive: true });
      file = path.join(dir, "records.json");
    }
    return file;
  }

  async function load() {
    if (cache) return;
    await (loading ??= (async () => {
      try {
        cache = JSON.parse(await fs.readFile(await resolveFile(), "utf8")) as Record<string, Record<string, Row>>;
      } catch {
        cache = {};
      }
    })());
  }

  // One save waits at a time, and it copies the records when its turn comes, not when it was asked for.
  // A copy for every change would pile up in memory whenever changes come faster than the disk takes them.
  let waiting = false;
  function persist() {
    if (waiting) return;
    waiting = true;
    writes = writes
      .then(async () => {
        const f = await resolveFile();
        // From here a change needs a save of its own: this one is about to copy what's there now.
        waiting = false;
        const snapshot = JSON.stringify(cache);
        const tmp = `${f}.${process.pid}.${Date.now()}.tmp`;
        await fs.writeFile(tmp, snapshot);
        await fs.rename(tmp, f);
      })
      .catch((err) => {
        waiting = false;
        console.error("[rainmaker] could not save records", err);
      });
  }

  const table = (kind: string) => (cache![kind] ??= {});
  const sorted = (kind: string, q: RecQuery) =>
    Object.values(table(kind))
      .filter((r) => (!q.before || r.at < q.before) && matches(r.data, q))
      .sort((a, b) => (q.order === "asc" ? a.at.localeCompare(b.at) : b.at.localeCompare(a.at)));

  return {
    async get(kind, id) {
      await load();
      const r = table(kind)[id];
      return r ? { data: structuredClone(r.data), v: r.v } : undefined;
    },
    async put(kind, id, data, at) {
      await load();
      const t = table(kind);
      t[id] = { at, v: (t[id]?.v ?? 0) + 1, data: structuredClone(data) };
      persist();
    },
    async cas(kind, id, data, at, v) {
      await load();
      const t = table(kind);
      if ((t[id]?.v ?? 0) !== v) return false;
      t[id] = { at, v: v + 1, data: structuredClone(data) };
      persist();
      return true;
    },
    async list(kind, q) {
      await load();
      return sorted(kind, q)
        .slice(0, q.limit ?? 100)
        .map((r) => structuredClone(r.data));
    },
    async count(kind, q) {
      await load();
      return sorted(kind, q).length;
    },
    async remove(kind, id) {
      await load();
      delete table(kind)[id];
      persist();
    },
    async prune(kind, keep) {
      await load();
      const t = table(kind);
      const drop = Object.entries(t)
        .sort((a, b) => b[1].at.localeCompare(a[1].at))
        .slice(keep);
      for (const [id] of drop) delete t[id];
      if (drop.length) persist();
      return drop.length;
    },
  };
}

// ── Postgres backend ──────────────────────────────────────────

function pgBackend(url: string): RecBackend {
  const sql = postgres(url, { max: 2, idle_timeout: 20, connect_timeout: 15, prepare: false, onnotice: () => {} });
  const json = (v: unknown) => sql.json(JSON.parse(JSON.stringify(v)) as postgres.JSONValue);
  let ready: Promise<void> | null = null;
  const init = () =>
    (ready ??= (async () => {
      await sql`create table if not exists rainmaker_records (kind text not null, id text not null, at timestamptz not null, version integer not null default 1, data jsonb not null, primary key (kind, id))`;
      await sql`create index if not exists rainmaker_records_kind_at on rainmaker_records (kind, at desc)`;
    })().catch((err) => {
      ready = null;
      throw err;
    }));
  const parse = (v: unknown) => (typeof v === "string" ? JSON.parse(v) : v);

  function where(kind: string, q: RecQuery) {
    let w = sql`kind = ${kind}`;
    if (q.match && Object.keys(q.match).length) w = sql`${w} and data @> ${json(q.match)}`;
    if (q.range && FIELD.test(q.range.field)) {
      if (q.range.gte !== undefined) w = sql`${w} and (data ->> ${q.range.field}::text) >= ${q.range.gte}`;
      if (q.range.lte !== undefined) w = sql`${w} and (data ->> ${q.range.field}::text) <= ${q.range.lte}`;
    }
    if (q.before) w = sql`${w} and at < ${q.before}`;
    return w;
  }

  return {
    async get(kind, id) {
      await init();
      const rows = await sql<{ data: unknown; version: number }[]>`select data, version from rainmaker_records where kind = ${kind} and id = ${id}`;
      return rows[0] ? { data: parse(rows[0].data), v: Number(rows[0].version) } : undefined;
    },
    async put(kind, id, data, at) {
      await init();
      await sql`insert into rainmaker_records (kind, id, at, data) values (${kind}, ${id}, ${at}, ${json(data)})
        on conflict (kind, id) do update set data = excluded.data, at = excluded.at, version = rainmaker_records.version + 1`;
    },
    async cas(kind, id, data, at, v) {
      await init();
      if (v === 0) {
        const rows = await sql`insert into rainmaker_records (kind, id, at, data) values (${kind}, ${id}, ${at}, ${json(data)}) on conflict (kind, id) do nothing returning version`;
        return rows.length > 0;
      }
      const rows = await sql`update rainmaker_records set data = ${json(data)}, at = ${at}, version = version + 1 where kind = ${kind} and id = ${id} and version = ${v} returning version`;
      return rows.length > 0;
    },
    async list(kind, q) {
      await init();
      const rows = await sql<{ data: unknown }[]>`select data from rainmaker_records where ${where(kind, q)} order by at ${q.order === "asc" ? sql`asc` : sql`desc`} limit ${q.limit ?? 100}`;
      return rows.map((r) => parse(r.data));
    },
    async count(kind, q) {
      await init();
      const rows = await sql<{ n: number }[]>`select count(*)::int as n from rainmaker_records where ${where(kind, q)}`;
      return Number(rows[0]?.n ?? 0);
    },
    async remove(kind, id) {
      await init();
      await sql`delete from rainmaker_records where kind = ${kind} and id = ${id}`;
    },
    async prune(kind, keep) {
      await init();
      const rows = await sql`delete from rainmaker_records where kind = ${kind} and id in (select id from rainmaker_records where kind = ${kind} order by at desc offset ${keep}) returning id`;
      return rows.length;
    },
  };
}

// ── Public API ────────────────────────────────────────────────

const g = globalThis as { __rmRecords?: RecBackend };

function backend(): RecBackend {
  if (!g.__rmRecords) {
    const url = databaseUrl();
    g.__rmRecords = url ? pgBackend(url) : fileBackend();
  }
  return g.__rmRecords;
}

const nowIso = () => new Date().toISOString();

export async function getRec<T>(kind: string, id: string): Promise<T | undefined> {
  return (await backend().get(kind, id))?.data as T | undefined;
}

export async function putRec<T>(kind: string, id: string, data: T, at: string = nowIso()): Promise<void> {
  await backend().put(kind, id, data, at);
}

/**
 * Read-modify-write one record. `fn` gets the current value (undefined when
 * there's none) and returns the new one, or undefined to leave it as it is.
 * It may run more than once when someone else writes at the same moment.
 */
export async function patchRec<T>(kind: string, id: string, fn: (cur: T | undefined) => T | undefined, at?: (next: T) => string): Promise<T | undefined> {
  const b = backend();
  for (let i = 0; i < 8; i++) {
    const cur = await b.get(kind, id);
    const next = fn(cur ? (structuredClone(cur.data) as T) : undefined);
    if (next === undefined) return cur?.data as T | undefined;
    if (await b.cas(kind, id, next, at ? at(next) : nowIso(), cur?.v ?? 0)) return next;
    await new Promise((r) => setTimeout(r, 15 * (i + 1) + Math.floor(Math.random() * 30)));
  }
  throw new Error("Too many changes at the same moment. Try again.");
}

export async function listRecs<T>(kind: string, q: RecQuery = {}): Promise<T[]> {
  return (await backend().list(kind, { ...q, limit: Math.min(5000, q.limit ?? 100) })) as T[];
}

export async function countRecs(kind: string, q: Omit<RecQuery, "limit" | "order"> = {}): Promise<number> {
  return backend().count(kind, q);
}

export async function deleteRec(kind: string, id: string): Promise<void> {
  await backend().remove(kind, id);
}

/** Keep the newest `keep` records of a kind; returns how many were removed. */
export async function pruneRecs(kind: string, keep: number): Promise<number> {
  return backend().prune(kind, keep);
}
