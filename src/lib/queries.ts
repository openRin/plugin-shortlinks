import type { RinD1Database } from "@openrin/contracts";
import {
  generateShortlinkCode,
  isValidShortlinkCode,
  normalizeStatusCode,
  type ShortlinkDTO,
  type ShortlinkListResponse,
  type ShortlinkStatusCode,
} from "./types.ts";

interface ShortlinkRow {
  readonly id: number;
  readonly code: string;
  readonly target_url: string;
  readonly title: string;
  readonly description: string;
  readonly status_code: number;
  readonly enabled: number;
  readonly clicks: number;
  readonly expires_at: string | null;
  readonly last_clicked_at: string | null;
  readonly created_at: string;
  readonly updated_at: string;
}

const SELECT_COLUMNS =
  "id, code, target_url, title, description, status_code, enabled, clicks, expires_at, last_clicked_at, created_at, updated_at";

function mapRowToDto(row: ShortlinkRow): ShortlinkDTO {
  return {
    id: Number(row.id),
    code: row.code,
    targetUrl: row.target_url,
    title: row.title ?? "",
    description: row.description ?? "",
    statusCode: normalizeStatusCode(Number(row.status_code)),
    enabled: Boolean(row.enabled),
    clicks: Number(row.clicks ?? 0),
    expiresAt: row.expires_at ?? null,
    lastClickedAt: row.last_clicked_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function escapeLikePattern(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_");
}

function isUniqueConstraintError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /UNIQUE constraint failed|constraint failed.*code|SQLITE_CONSTRAINT/i.test(msg);
}

export interface ListShortlinksOptions {
  readonly limit: number;
  readonly offset: number;
  readonly q?: string;
  readonly enabled?: boolean;
}

export async function listShortlinks(
  db: RinD1Database,
  options: ListShortlinksOptions,
): Promise<ShortlinkListResponse> {
  const conditions: string[] = [];
  const params: Array<string | number> = [];

  if (options.q && options.q.trim().length > 0) {
    const pattern = `%${escapeLikePattern(options.q.trim())}%`;
    conditions.push(
      "(code LIKE ? ESCAPE '\\' OR target_url LIKE ? ESCAPE '\\' OR title LIKE ? ESCAPE '\\')",
    );
    params.push(pattern, pattern, pattern);
  }

  if (typeof options.enabled === "boolean") {
    conditions.push("enabled = ?");
    params.push(options.enabled ? 1 : 0);
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  const listSql = `SELECT ${SELECT_COLUMNS} FROM shortlinks ${whereSql} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`;
  const countSql = `SELECT COUNT(*) AS total FROM shortlinks ${whereSql}`;

  const listStmt = db.prepare(listSql).bind(...params, options.limit, options.offset);
  const countStmt = db.prepare(countSql).bind(...params);

  let rows: ShortlinkRow[] = [];
  let total = 0;

  if (typeof db.batch === "function") {
    const [listRes, countRes] = await db.batch([listStmt, countStmt]);
    rows = (listRes?.results ?? []) as unknown as ShortlinkRow[];
    const countRow = countRes?.results?.[0] as { total?: number } | undefined;
    total = Number(countRow?.total ?? 0);
  } else {
    const [listRes, countRow] = await Promise.all([
      listStmt.all<ShortlinkRow>(),
      countStmt.first<{ total?: number }>(),
    ]);
    rows = listRes.results ?? [];
    total = Number(countRow?.total ?? 0);
  }

  return {
    items: rows.map(mapRowToDto),
    total,
    limit: options.limit,
    offset: options.offset,
  };
}

export async function getShortlinkById(
  db: RinD1Database,
  id: number,
): Promise<ShortlinkDTO | null> {
  const row = await db
    .prepare(`SELECT ${SELECT_COLUMNS} FROM shortlinks WHERE id = ? LIMIT 1`)
    .bind(id)
    .first<ShortlinkRow>();
  return row ? mapRowToDto(row) : null;
}

export async function getShortlinkByCode(
  db: RinD1Database,
  code: string,
): Promise<ShortlinkDTO | null> {
  if (!isValidShortlinkCode(code)) return null;
  const row = await db
    .prepare(`SELECT ${SELECT_COLUMNS} FROM shortlinks WHERE code = ? LIMIT 1`)
    .bind(code)
    .first<ShortlinkRow>();
  return row ? mapRowToDto(row) : null;
}

export interface CreateShortlinkRecordInput {
  readonly code?: string;
  readonly targetUrl: string;
  readonly title: string;
  readonly description: string;
  readonly statusCode: ShortlinkStatusCode;
  readonly enabled: boolean;
  readonly expiresAt: string | null;
}

export type CreateShortlinkResult =
  | { readonly ok: true; readonly item: ShortlinkDTO }
  | { readonly ok: false; readonly reason: "duplicate" };

export async function createShortlink(
  db: RinD1Database,
  input: CreateShortlinkRecordInput,
): Promise<CreateShortlinkResult> {
  const nowIso = new Date().toISOString();
  const hasCustomCode = typeof input.code === "string" && input.code.length > 0;
  const maxAttempts = hasCustomCode ? 1 : 5;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const code = hasCustomCode ? input.code! : generateShortlinkCode();
    try {
      const inserted = await db
        .prepare(
          `INSERT INTO shortlinks (code, target_url, title, description, status_code, enabled, clicks, expires_at, last_clicked_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 0, ?, NULL, ?, ?)
           RETURNING ${SELECT_COLUMNS}`,
        )
        .bind(
          code,
          input.targetUrl,
          input.title,
          input.description,
          input.statusCode,
          input.enabled ? 1 : 0,
          input.expiresAt,
          nowIso,
          nowIso,
        )
        .first<ShortlinkRow>();

      if (inserted) {
        return { ok: true, item: mapRowToDto(inserted) };
      }

      const fallback = await getShortlinkByCode(db, code);
      if (fallback) {
        return { ok: true, item: fallback };
      }
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        if (hasCustomCode || attempt === maxAttempts - 1) {
          return { ok: false, reason: "duplicate" };
        }
        continue;
      }
      throw err;
    }
  }

  return { ok: false, reason: "duplicate" };
}

export interface UpdateShortlinkRecordInput {
  readonly code?: string;
  readonly targetUrl?: string;
  readonly title?: string;
  readonly description?: string;
  readonly statusCode?: ShortlinkStatusCode;
  readonly enabled?: boolean;
  readonly expiresAt?: string | null;
}

export type UpdateShortlinkResult =
  | { readonly ok: true; readonly item: ShortlinkDTO }
  | { readonly ok: false; readonly reason: "not_found" | "duplicate" };

export async function updateShortlink(
  db: RinD1Database,
  id: number,
  input: UpdateShortlinkRecordInput,
): Promise<UpdateShortlinkResult> {
  const sets: string[] = [];
  const binds: unknown[] = [];
  if (input.code !== undefined) {
    sets.push("code = ?");
    binds.push(input.code);
  }
  if (input.targetUrl !== undefined) {
    sets.push("target_url = ?");
    binds.push(input.targetUrl);
  }
  if (input.title !== undefined) {
    sets.push("title = ?");
    binds.push(input.title);
  }
  if (input.description !== undefined) {
    sets.push("description = ?");
    binds.push(input.description);
  }
  if (input.statusCode !== undefined) {
    sets.push("status_code = ?");
    binds.push(input.statusCode);
  }
  if (input.enabled !== undefined) {
    sets.push("enabled = ?");
    binds.push(input.enabled ? 1 : 0);
  }
  if (input.expiresAt !== undefined) {
    sets.push("expires_at = ?");
    binds.push(input.expiresAt);
  }
  if (sets.length === 0) {
    const existing = await getShortlinkById(db, id);
    return existing ? { ok: true, item: existing } : { ok: false, reason: "not_found" };
  }
  const updatedAt = new Date().toISOString();
  sets.push("updated_at = ?");
  binds.push(updatedAt, id);

  try {
    const updated = await db
      .prepare(
        `UPDATE shortlinks
         SET ${sets.join(", ")}
         WHERE id = ?
         RETURNING ${SELECT_COLUMNS}`,
      )
      .bind(...binds)
      .first<ShortlinkRow>();

    if (!updated) {
      return { ok: false, reason: "not_found" };
    }
    return { ok: true, item: mapRowToDto(updated) };
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      return { ok: false, reason: "duplicate" };
    }
    throw err;
  }
}

export async function deleteShortlink(db: RinD1Database, id: number): Promise<boolean> {
  const result = await db.prepare("DELETE FROM shortlinks WHERE id = ?").bind(id).run();
  const changes = Number((result as { meta?: { changes?: number } }).meta?.changes ?? 0);
  return changes > 0;
}

export async function recordShortlinkClick(
  db: RinD1Database,
  id: number,
  nowIso = new Date().toISOString(),
): Promise<void> {
  await db
    .prepare("UPDATE shortlinks SET clicks = clicks + 1, last_clicked_at = ? WHERE id = ?")
    .bind(nowIso, id)
    .run();
}
