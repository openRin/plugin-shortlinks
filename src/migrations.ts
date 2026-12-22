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

export function isMissingShortlinksSchemaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /no such (?:table|column)/i.test(msg);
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
