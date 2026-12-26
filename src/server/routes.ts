import { Router, type RouterContext } from "@openrin/contracts/router";
import type { ServerEnv } from "@openrin/server";
import { requirePermission } from "@openrin/server/auth";
import { skipD1Bookmark } from "@openrin/server/d1-session";
import { localizedErrorPayload, validateJson } from "@openrin/server/errors";
import {
  createShortlink,
  deleteShortlink,
  listShortlinks,
  updateShortlink,
} from "../lib/queries.ts";
import { resolveShortlinkRedirect, type ShortlinkExecContext } from "../lib/redirect.ts";
import {
  CreateShortlinkSchema,
  isValidShortlinkCode,
  normalizeExpiresAt,
  normalizeStatusCode,
  normalizeTargetUrl,
  SHORTLINK_DEFAULT_PAGE_SIZE,
  SHORTLINK_MAX_PAGE_SIZE,
  type ShortlinkInputPayload,
  type ShortlinkUpdatePayload,
  UpdateShortlinkSchema,
} from "../lib/types.ts";
import {
  ensureShortlinksTable,
  isD1ReadOnlyOrQuotaError,
  isMissingShortlinksSchemaError,
} from "../migrations.ts";
import { registerShortlinksServerErrors } from "./errors.ts";

async function d1QuotaResponse(c: RouterContext<ServerEnv>, action: string, err: unknown) {
  skipD1Bookmark(c);
  console.warn(`[shortlinks] ${action} degraded due to D1 quota/read-only:`, err);
  return c.json(
    await localizedErrorPayload(c, "SERVICE_UNAVAILABLE", "common.d1QuotaExceeded"),
    503,
    { "X-Rin-Degraded": "d1-write-quota" },
  );
}

function parsePositiveInt(raw: string | undefined): number | null {
  if (!raw || !/^\d+$/.test(raw)) return null;
  const num = Number(raw);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

function parseLimit(raw: string | undefined): number {
  const num = raw ? Number(raw) : SHORTLINK_DEFAULT_PAGE_SIZE;
  if (!Number.isFinite(num) || num <= 0) return SHORTLINK_DEFAULT_PAGE_SIZE;
  return Math.min(SHORTLINK_MAX_PAGE_SIZE, Math.floor(num));
}

function parseOffset(raw: string | undefined): number {
  const num = raw ? Number(raw) : 0;
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.floor(num);
}

function parseEnabledFilter(raw: string | undefined): boolean | undefined {
  if (raw === "true" || raw === "1") return true;
  if (raw === "false" || raw === "0") return false;
  return undefined;
}

export function createShortlinksRoutes() {
  registerShortlinksServerErrors();
  const app = new Router<ServerEnv>();
  app.use("*", requirePermission("site:manage"));

  app.get("/", async (c) => {
    const db = c.get("rawDb");
    const limit = parseLimit(c.req.query("limit"));
    const offset = parseOffset(c.req.query("offset"));
    const q = c.req.query("q") ?? undefined;
    const enabled = parseEnabledFilter(c.req.query("enabled"));
    try {
      const result = await listShortlinks(db, { limit, offset, q, enabled });
      return c.json(result);
    } catch (err) {
      if (isMissingShortlinksSchemaError(err)) {
        return c.json({ items: [], total: 0, limit, offset });
      }
      throw err;
    }
  });

  app.post("/", validateJson(CreateShortlinkSchema, "shortlinks.invalidPayload"), async (c) => {
    skipD1Bookmark(c);

    const input = c.req.valid<ShortlinkInputPayload>("json");
    const trimmedCode = input.code?.trim();
    if (trimmedCode && !isValidShortlinkCode(trimmedCode)) {
      return c.json(await localizedErrorPayload(c, "BAD_REQUEST", "shortlinks.invalidCode"), 400);
    }

    const targetUrl = normalizeTargetUrl(input.targetUrl);
    if (!targetUrl) {
      return c.json(await localizedErrorPayload(c, "BAD_REQUEST", "shortlinks.invalidUrl"), 400);
    }

    const expires = normalizeExpiresAt(input.expiresAt);
    if (!expires.ok) {
      return c.json(
        await localizedErrorPayload(c, "BAD_REQUEST", "shortlinks.invalidExpiresAt"),
        400,
      );
    }

    const db = c.get("rawDb");
    try {
      await ensureShortlinksTable(db);

      const result = await createShortlink(db, {
        code: trimmedCode || undefined,
        targetUrl,
        title: input.title?.trim() ?? "",
        description: input.description?.trim() ?? "",
        statusCode: normalizeStatusCode(input.statusCode),
        enabled: input.enabled ?? true,
        expiresAt: expires.value,
      });

      if (!result.ok) {
        return c.json(await localizedErrorPayload(c, "CONFLICT", "shortlinks.duplicateCode"), 409);
      }

      return c.json(result.item, 201);
    } catch (err) {
      if (isD1ReadOnlyOrQuotaError(err)) {
        return d1QuotaResponse(c, "create", err);
      }
      throw err;
    }
  });

  app.put("/:id", validateJson(UpdateShortlinkSchema, "shortlinks.invalidPayload"), async (c) => {
    skipD1Bookmark(c);

    const id = parsePositiveInt(c.req.param("id"));
    if (id === null) {
      return c.json(await localizedErrorPayload(c, "BAD_REQUEST", "shortlinks.invalidId"), 400);
    }

    const input = c.req.valid<ShortlinkUpdatePayload>("json");
    let nextCode: string | undefined;
    if (input.code !== undefined) {
      const trimmed = input.code.trim();
      if (!isValidShortlinkCode(trimmed)) {
        return c.json(await localizedErrorPayload(c, "BAD_REQUEST", "shortlinks.invalidCode"), 400);
      }
      nextCode = trimmed;
    }

    let nextTargetUrl: string | undefined;
    if (input.targetUrl !== undefined) {
      const normalized = normalizeTargetUrl(input.targetUrl);
      if (!normalized) {
        return c.json(await localizedErrorPayload(c, "BAD_REQUEST", "shortlinks.invalidUrl"), 400);
      }
      nextTargetUrl = normalized;
    }

    let nextExpiresAt: string | null | undefined;
    if (input.expiresAt !== undefined) {
      const expires = normalizeExpiresAt(input.expiresAt);
      if (!expires.ok) {
        return c.json(
          await localizedErrorPayload(c, "BAD_REQUEST", "shortlinks.invalidExpiresAt"),
          400,
        );
      }
      nextExpiresAt = expires.value;
    }

    const db = c.get("rawDb");
    try {
      await ensureShortlinksTable(db);

      const result = await updateShortlink(db, id, {
        code: nextCode,
        targetUrl: nextTargetUrl,
        title: input.title !== undefined ? input.title.trim() : undefined,
        description: input.description !== undefined ? input.description.trim() : undefined,
        statusCode:
          input.statusCode !== undefined ? normalizeStatusCode(input.statusCode) : undefined,
        enabled: input.enabled,
        expiresAt: nextExpiresAt,
      });

      if (!result.ok) {
        if (result.reason === "not_found") {
          return c.json(await localizedErrorPayload(c, "NOT_FOUND", "shortlinks.notFound"), 404);
        }
        return c.json(await localizedErrorPayload(c, "CONFLICT", "shortlinks.duplicateCode"), 409);
      }

      return c.json(result.item);
    } catch (err) {
      if (isD1ReadOnlyOrQuotaError(err)) {
        return d1QuotaResponse(c, "update", err);
      }
      throw err;
    }
  });

  app.delete("/:id", async (c) => {
    skipD1Bookmark(c);

    const id = parsePositiveInt(c.req.param("id"));
    if (id === null) {
      return c.json(await localizedErrorPayload(c, "BAD_REQUEST", "shortlinks.invalidId"), 400);
    }

    const db = c.get("rawDb");
    try {
      await ensureShortlinksTable(db);

      const deleted = await deleteShortlink(db, id);
      if (!deleted) {
        return c.json(await localizedErrorPayload(c, "NOT_FOUND", "shortlinks.notFound"), 404);
      }

      return c.json({ ok: true, id });
    } catch (err) {
      if (isD1ReadOnlyOrQuotaError(err)) {
        return d1QuotaResponse(c, "delete", err);
      }
      throw err;
    }
  });

  return app;
}

export function createShortlinksPublicRoutes() {
  registerShortlinksServerErrors();
  const app = new Router<ServerEnv>();

  const handleRedirect = async (c: RouterContext<ServerEnv>) => {
    skipD1Bookmark(c);

    const rawCode = c.req.param("code") ?? "";
    let decoded: string;
    try {
      decoded = decodeURIComponent(rawCode);
    } catch {
      c.header("Cache-Control", "no-store");
      c.header("X-Robots-Tag", "noindex, nofollow");
      return c.json(await localizedErrorPayload(c, "NOT_FOUND", "shortlinks.notFound"), 404);
    }

    const db = c.get("rawDb");
    const execCtx = c.executionCtx as ShortlinkExecContext | undefined;
    const resolved = await resolveShortlinkRedirect(db, decoded, execCtx);
    if (resolved.kind === "not_found") {
      c.header("Cache-Control", "no-store");
      c.header("X-Robots-Tag", "noindex, nofollow");
      return c.json(await localizedErrorPayload(c, "NOT_FOUND", "shortlinks.notFound"), 404);
    }

    if (resolved.kind === "expired") {
      return c.text("Short link has expired", 410, {
        "Cache-Control": "no-store",
        "X-Robots-Tag": "noindex, nofollow",
      });
    }

    c.header("Cache-Control", "no-store");
    c.header("X-Robots-Tag", "noindex, nofollow");
    return c.redirect(resolved.location, resolved.status);
  };

  app.get("/go/:code", handleRedirect);
  app.get("/s/:code", handleRedirect);

  return app;
}
