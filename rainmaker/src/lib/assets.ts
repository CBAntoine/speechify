import "server-only";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import postgres from "postgres";
import { databaseUrl, newId } from "./store";

// Binary files Rainmaker makes (ad art, voiceovers): a table in Postgres, or
// files next to the JSON database. Kept out of the main document so it stays
// small.

export interface Asset {
  id: string;
  mime: string;
  bytes: Buffer;
  createdAt: string;
}

const MAX_BYTES = 12 * 1024 * 1024;
/** Video clips are bigger than pictures and voices. */
const MAX_VIDEO_BYTES = 24 * 1024 * 1024;

type State = { sql?: postgres.Sql; ready?: Promise<void>; dir?: string };
const g = globalThis as { __rmAssets?: State };
const state: State = (g.__rmAssets ??= {});

function pg(): postgres.Sql | undefined {
  const url = databaseUrl();
  if (!url) return undefined;
  state.sql ??= postgres(url, { max: 2, idle_timeout: 20, connect_timeout: 15, prepare: false, onnotice: () => {} });
  state.ready ??= state.sql`create table if not exists rainmaker_assets (id text primary key, mime text not null, bytes bytea not null, created_at timestamptz not null default now())`
    .then(() => undefined)
    .catch((err) => {
      state.ready = undefined;
      throw err;
    });
  return state.sql;
}

async function dir(): Promise<string> {
  if (state.dir) return state.dir;
  const preferred = path.join(process.env.DATA_DIR || path.join(process.cwd(), ".data"), "assets");
  try {
    await fs.mkdir(preferred, { recursive: true });
    state.dir = preferred;
  } catch {
    state.dir = path.join(os.tmpdir(), "rainmaker-data", "assets");
    await fs.mkdir(state.dir, { recursive: true });
  }
  return state.dir;
}

const SAFE_ID = /^asset_[a-z0-9]+$/;

export async function putAsset(bytes: Buffer, mime: string): Promise<string> {
  if (bytes.length > (mime.startsWith("video/") ? MAX_VIDEO_BYTES : MAX_BYTES)) throw new Error("File too large to store");
  const id = newId("asset");
  const sql = pg();
  if (sql) {
    await state.ready;
    await sql`insert into rainmaker_assets (id, mime, bytes) values (${id}, ${mime}, ${bytes})`;
  } else {
    const d = await dir();
    await fs.writeFile(path.join(d, id), bytes);
    await fs.writeFile(path.join(d, `${id}.json`), JSON.stringify({ mime, createdAt: new Date().toISOString() }));
  }
  return id;
}

export async function getAsset(id: string): Promise<Asset | undefined> {
  if (!SAFE_ID.test(id)) return undefined;
  const sql = pg();
  if (sql) {
    await state.ready;
    const rows = await sql<{ mime: string; bytes: Buffer; created_at: Date }[]>`select mime, bytes, created_at from rainmaker_assets where id = ${id}`;
    return rows[0] ? { id, mime: rows[0].mime, bytes: Buffer.from(rows[0].bytes), createdAt: rows[0].created_at.toISOString() } : undefined;
  }
  const d = await dir();
  try {
    const meta = JSON.parse(await fs.readFile(path.join(d, `${id}.json`), "utf8")) as { mime: string; createdAt: string };
    return { id, mime: meta.mime, bytes: await fs.readFile(path.join(d, id)), createdAt: meta.createdAt };
  } catch {
    return undefined;
  }
}

/**
 * Part of a stored file: up to `length` bytes from `start`, with the whole
 * file's size. Video players read a clip a piece at a time, and the app's
 * host sends at most 4.5 MB in one answer.
 */
export async function getAssetPart(id: string, start: number, length: number): Promise<{ mime: string; size: number; bytes: Buffer } | undefined> {
  if (!SAFE_ID.test(id) || !Number.isSafeInteger(start) || start < 0) return undefined;
  const n = Math.max(0, Math.floor(length));
  const sql = pg();
  if (sql) {
    await state.ready;
    const rows = await sql<{ mime: string; size: number; part: Buffer }[]>`select mime, octet_length(bytes) as size, substring(bytes from ${start + 1} for ${n}) as part from rainmaker_assets where id = ${id}`;
    const r = rows[0];
    return r ? { mime: r.mime, size: Number(r.size), bytes: Buffer.from(r.part ?? []) } : undefined;
  }
  const d = await dir();
  try {
    const meta = JSON.parse(await fs.readFile(path.join(d, `${id}.json`), "utf8")) as { mime: string };
    const fh = await fs.open(path.join(d, id), "r");
    try {
      const { size } = await fh.stat();
      const take = Math.max(0, Math.min(n, size - start));
      const bytes = Buffer.alloc(take);
      if (take) await fh.read(bytes, 0, take, start);
      return { mime: meta.mime, size, bytes };
    } finally {
      await fh.close();
    }
  } catch {
    return undefined;
  }
}

export async function deleteAssets(ids: string[]): Promise<void> {
  const safe = ids.filter((id) => SAFE_ID.test(id));
  if (!safe.length) return;
  const sql = pg();
  if (sql) {
    await state.ready;
    await sql`delete from rainmaker_assets where id in ${sql(safe)}`;
    return;
  }
  const d = await dir();
  await Promise.all(safe.flatMap((id) => [fs.rm(path.join(d, id), { force: true }), fs.rm(path.join(d, `${id}.json`), { force: true })]));
}
