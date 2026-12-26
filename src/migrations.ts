import type { RinD1Database } from "@openrin/contracts";
import type { PluginMigration } from "@openrin/plugin-kernel/server";

const SHORTLINKS_SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS shortlinks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  target_url TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  status_code INTEGER NOT NULL DEFAULT 302,
  enabled INTEGER NOT NULL DEFAULT 1,
  clicks INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT,
  last_clicked_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
)`,
  "CREATE INDEX IF NOT EXISTS idx_shortlinks_enabled ON shortlinks (enabled)",
  "CREATE INDEX IF NOT EXISTS idx_shortlinks_created_at ON shortlinks (created_at DESC)",
] as const;

export const SHORTLINKS_OWNED_TABLES = ["shortlinks"] as const;

export const SHORTLINKS_MIGRATIONS: readonly PluginMigration[] = [
  {
    name: "0001_init_shortlinks.sql",
    ownedTables: SHORTLINKS_OWNED_TABLES,
    sql: `${SHORTLINKS_SCHEMA_STATEMENTS.join(";\n")};`,
  },
];

const ensuredDbs = new WeakSet<object>();
const inFlightEnsures = new WeakMap<object, Promise<void>>();

async function runEnsureShortlinksTable(db: RinD1Database): Promise<void> {
  if (typeof db.batch === "function") {
    await db.batch(SHORTLINKS_SCHEMA_STATEMENTS.map((stmt) => db.prepare(stmt)));
  } else {
    for (const stmt of SHORTLINKS_SCHEMA_STATEMENTS) {
      await db.prepare(stmt).run();
    }
  }
  ensuredDbs.add(db);
}

export async function ensureShortlinksTable(db: RinD1Database): Promise<void> {
  if (ensuredDbs.has(db)) return;
  const existing = inFlightEnsures.get(db);
  if (existing) return existing;

  const task = runEnsureShortlinksTable(db).finally(() => {
    inFlightEnsures.delete(db);
  });
  inFlightEnsures.set(db, task);
  return task;
}

const MISSING_SCHEMA_RE = /no such (?:table|column)/i;
const D1_READONLY_OR_QUOTA_RE =
  /D1_ERROR.*(?:daily row (?:write|read) limit|exceeded|limit|quota|storage limit|free tier)|attempt to write a readonly database|SQLITE_READONLY|database is read-only|cannot write|daily row/i;

function matchesErrorChain(err: unknown, pattern: RegExp): boolean {
  let current: unknown = err;
  const seen = new Set<object>();
  for (let depth = 0; current != null && depth < 5; depth += 1) {
    if (typeof current === "object") {
      if (seen.has(current)) break;
      seen.add(current);
    }
    const msg = current instanceof Error ? current.message : String(current);
    if (pattern.test(msg)) return true;
    current =
      typeof current === "object" && "cause" in current
        ? (current as { cause?: unknown }).cause
        : undefined;
  }
  return false;
}

export function isMissingShortlinksSchemaError(err: unknown): boolean {
  return matchesErrorChain(err, MISSING_SCHEMA_RE);
}

export function isD1ReadOnlyOrQuotaError(err: unknown): boolean {
  return matchesErrorChain(err, D1_READONLY_OR_QUOTA_RE);
}

export async function withShortlinksSchema<T>(db: RinD1Database, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (!isMissingShortlinksSchemaError(err)) throw err;
    await ensureShortlinksTable(db);
    return fn();
  }
}

export default SHORTLINKS_MIGRATIONS;
