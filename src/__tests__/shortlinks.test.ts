import { Database } from "bun:sqlite";
import { describe, expect, it } from "bun:test";
import type { RinD1Database, RinD1PreparedStatement, RinD1Result } from "@openrin/contracts";
import { Router } from "@openrin/contracts/router";
import type {
  McpService,
  McpToolDefinition,
  McpToolExecutionContext,
} from "@openrin/plugin-kernel/server";
import type {
  SsrPageDefinition,
  SsrPageMatchContext,
  SsrRegistryService,
} from "@openrin/plugin-kernel/ssr";
import type { ServerEnv } from "@openrin/server";
import { AppError } from "@openrin/server/errors";
import manifest from "../../rin.plugin.json";
import { resolveShortlinkRedirect, type ShortlinkExecContext } from "../lib/redirect.ts";
import {
  generateShortlinkCode,
  isSafeRedirectUrl,
  isValidShortlinkCode,
  normalizeExpiresAt,
} from "../lib/types.ts";
import {
  ensureShortlinksTable,
  isD1ReadOnlyOrQuotaError,
  isMissingShortlinksSchemaError,
  SHORTLINKS_MIGRATIONS,
} from "../migrations.ts";
import { registerShortlinksMcpTools } from "../server/mcp.ts";
import { createShortlinksPublicRoutes, createShortlinksRoutes } from "../server/routes.ts";
import { matchShortlinkPath, shortlinksSsrPlugin } from "../ssr.tsx";

function createD1Adapter(): RinD1Database {
  const sqlite = new Database(":memory:");

  const makeStatement = (
    query: string,
    bound: readonly unknown[] = [],
  ): RinD1PreparedStatement => ({
    bind(...values: unknown[]) {
      return makeStatement(query, values);
    },
    async first<T = Record<string, unknown>>() {
      const stmt = sqlite.query(query);
      const row = stmt.get(...(bound as never[])) as T | null;
      return row ?? null;
    },
    async all<T = Record<string, unknown>>() {
      const stmt = sqlite.query(query);
      const results = stmt.all(...(bound as never[])) as T[];
      return {
        results,
        success: true,
        meta: {},
      } as RinD1Result<T>;
    },
    async run() {
      const stmt = sqlite.query(query);
      const info = stmt.run(...(bound as never[]));
      return {
        results: [],
        success: true,
        meta: { changes: info.changes, last_row_id: Number(info.lastInsertRowid) },
      };
    },
  });

  const db = {
    prepare(query: string) {
      return makeStatement(query);
    },
    async batch(statements: RinD1PreparedStatement[]) {
      const results: RinD1Result[] = [];
      for (const stmt of statements) {
        results.push(await stmt.all());
      }
      return results;
    },
    async exec(query: string) {
      sqlite.exec(query);
      return { count: 0, duration: 0 };
    },
    async dump() {
      return new ArrayBuffer(0);
    },
  };

  return db as unknown as RinD1Database;
}

function createAdminTestApp(db: RinD1Database, role: "admin" | "user" | null = "admin") {
  const root = new Router<ServerEnv>();
  root.onError((err, c) => {
    if (err instanceof AppError) {
      return c.json({ error: { code: err.code, message: err.message } }, err.status as never);
    }
    return c.json({ error: { code: "INTERNAL", message: String(err) } }, 500);
  });
  root.use("*", async (c, next) => {
    c.set("rawDb", db as unknown as D1Database);
    c.set(
      "user",
      role
        ? {
            id: 1,
            username: role,
            displayName: role,
            email: null,
            avatarUrl: null,
            role,
            status: "active",
            createdAt: "2026-04-01T00:00:00Z",
          }
        : null,
    );
    await next();
  });
  root.route("/v1/admin/shortlinks", createShortlinksRoutes());

  return {
    async request(path: string, init?: RequestInit) {
      const req = new Request(`https://blog.example.com/v1/admin/shortlinks${path}`, init);
      return root.fetch(req);
    },
  };
}

function createPublicTestApp(db: RinD1Database) {
  const root = new Router<ServerEnv>();
  root.onError((err, c) => {
    if (err instanceof AppError) {
      return c.json({ error: { code: err.code, message: err.message } }, err.status as never);
    }
    return c.json({ error: { code: "INTERNAL", message: String(err) } }, 500);
  });
  root.use("*", async (c, next) => {
    c.set("rawDb", db as unknown as D1Database);
    c.set("user", null);
    await next();
  });
  root.route("/v1/shortlinks", createShortlinksPublicRoutes());

  return {
    async request(path: string, init?: RequestInit, execCtx?: ShortlinkExecContext) {
      const req = new Request(`https://blog.example.com/v1/shortlinks${path}`, init);
      return root.fetch(req, undefined, execCtx as never);
    },
  };
}

function createSsrHarness(db: RinD1Database, execCtx?: ShortlinkExecContext) {
  const pages: SsrPageDefinition[] = [];
  const registry: SsrRegistryService = {
    addPage(def) {
      pages.push(def as SsrPageDefinition);
      return () => {};
    },
    addSlot: () => () => {},
    addNavItem: () => () => {},
    addProseEmbed: () => () => {},
    addLiveFragment: () => () => {},
    registerEnhancerTrigger: () => () => {},
    extendPageBatch: () => () => {},
  };

  shortlinksSsrPlugin.apply(
    {
      config: {},
      require: () => registry,
      service: () => registry,
      onDispose: () => {},
    } as never,
    {},
  );

  return {
    async resolve(path: string) {
      const url = new URL(`https://blog.example.com${path}`);
      for (const page of pages) {
        const params = page.match(path);
        if (!params) continue;
        const ctx: SsrPageMatchContext & { execCtx?: ShortlinkExecContext } = {
          path,
          url,
          db,
          site: {},
          preloadedSite: {},
          ...(execCtx ? { execCtx } : {}),
        };
        return page.load(ctx, params);
      }
      return null;
    },
  };
}

function createMcpHarness(db: RinD1Database) {
  const tools = new Map<string, McpToolDefinition>();
  const service: McpService = {
    registerTool(def) {
      tools.set(def.name, def);
      return () => {
        tools.delete(def.name);
      };
    },
    registerApiTool: () => () => {},
    listTools: () => Array.from(tools.values()),
    async executeTool(name, args, ctx) {
      const tool = tools.get(name);
      if (!tool) return null;
      return tool.execute(args, ctx);
    },
  };

  registerShortlinksMcpTools(service);

  const ctx: McpToolExecutionContext = {
    origin: "https://blog.example.com",
    headers: new Headers(),
    user: null,
    authMode: "pat",
    sessionId: null,
    rawDb: db,
    internalFetch: async () => new Response("not implemented", { status: 501 }),
  };

  return {
    names: () => Array.from(tools.keys()),
    call: (name: string, args: Record<string, unknown>) => service.executeTool(name, args, ctx),
  };
}

describe("shortlinks validation helpers", () => {
  it("validates short codes strictly", () => {
    expect(isValidShortlinkCode("abc-123_XYZ")).toBe(true);
    expect(isValidShortlinkCode("a".repeat(64))).toBe(true);
    expect(isValidShortlinkCode("")).toBe(false);
    expect(isValidShortlinkCode("a".repeat(65))).toBe(false);
    expect(isValidShortlinkCode("bad/code")).toBe(false);
    expect(isValidShortlinkCode("hello world")).toBe(false);
    expect(isValidShortlinkCode("<script>")).toBe(false);
  });

  it("allows only http and https redirect URLs", () => {
    expect(isSafeRedirectUrl("https://openrin.org/docs")).toBe(true);
    expect(isSafeRedirectUrl("http://example.com/path?a=1#b")).toBe(true);
    expect(isSafeRedirectUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeRedirectUrl("data:text/html,<script>alert(1)</script>")).toBe(false);
    expect(isSafeRedirectUrl("vbscript:msgbox(1)")).toBe(false);
    expect(isSafeRedirectUrl("ftp://example.com/file")).toBe(false);
    expect(isSafeRedirectUrl("https://user:pass@example.com/path")).toBe(false);
    expect(isSafeRedirectUrl("https://user@example.com/path")).toBe(false);
    expect(isSafeRedirectUrl("https://:pass@example.com/path")).toBe(false);
    expect(isSafeRedirectUrl("http://admin:secret@openrin.org/")).toBe(false);
    expect(isSafeRedirectUrl("not-a-url")).toBe(false);
  });

  it("generates URL-safe 6-char codes and normalizes expiration dates", () => {
    const code = generateShortlinkCode();
    expect(code.length).toBe(6);
    expect(isValidShortlinkCode(code)).toBe(true);
    expect(normalizeExpiresAt(null)).toEqual({ ok: true, value: null });
    expect(normalizeExpiresAt("")).toEqual({ ok: true, value: null });
    expect(normalizeExpiresAt("not-a-date")).toEqual({ ok: false });
    const iso = normalizeExpiresAt("2030-01-02T03:04:05Z");
    expect(iso.ok).toBe(true);
    if (iso.ok) expect(iso.value).toBe("2030-01-02T03:04:05.000Z");
  });

  it("matches /go/:code and /s/:code paths", () => {
    expect(matchShortlinkPath("/go/docs")).toEqual({ code: "docs" });
    expect(matchShortlinkPath("/s/my_link-1")).toEqual({ code: "my_link-1" });
    expect(matchShortlinkPath("/go/bad%2Fcode")).toBeNull();
    expect(matchShortlinkPath("/other/docs")).toBeNull();
  });
});

describe("shortlinks migrations & schema", () => {
  it("declares ownedTables and creates table idempotently", async () => {
    expect(SHORTLINKS_MIGRATIONS[0]?.name).toBe("0001_init_shortlinks.sql");
    expect(SHORTLINKS_MIGRATIONS[0]?.ownedTables).toEqual(["shortlinks"]);

    const db = createD1Adapter();
    await ensureShortlinksTable(db);
    await ensureShortlinksTable(db);

    const row = await db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'shortlinks'")
      .first<{ name: string }>();
    expect(row?.name).toBe("shortlinks");
  });
});

describe("shortlinks SSR redirects", () => {
  it("redirects /go/:code (302) and /s/:code (301) and increments clicks", async () => {
    const db = createD1Adapter();
    await ensureShortlinksTable(db);
    const ssr = createSsrHarness(db);

    await db
      .prepare(
        "INSERT INTO shortlinks (code, target_url, title, description, status_code, enabled, clicks, expires_at, last_clicked_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 0, NULL, NULL, ?, ?)",
      )
      .bind(
        "docs",
        "https://docs.openrin.org/",
        "Docs",
        "",
        302,
        1,
        "2026-01-01T00:00:00.000Z",
        "2026-01-01T00:00:00.000Z",
      )
      .run();

    await db
      .prepare(
        "INSERT INTO shortlinks (code, target_url, title, description, status_code, enabled, clicks, expires_at, last_clicked_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 0, NULL, NULL, ?, ?)",
      )
      .bind(
        "gh",
        "https://github.com/openRin/Rin",
        "GitHub",
        "",
        301,
        1,
        "2026-01-01T00:00:00.000Z",
        "2026-01-01T00:00:00.000Z",
      )
      .run();

    const first = await ssr.resolve("/go/docs");
    expect(first?.rawResponse?.status).toBe(302);
    expect(first?.rawResponse?.cacheControl).toBe("no-store");
    expect(first?.rawResponse?.headers?.Location).toBe("https://docs.openrin.org/");

    const second = await ssr.resolve("/s/gh");
    expect(second?.rawResponse?.status).toBe(301);
    expect(second?.rawResponse?.headers?.Location).toBe("https://github.com/openRin/Rin");

    await ssr.resolve("/s/docs");

    const docsRow = await db
      .prepare("SELECT clicks, last_clicked_at FROM shortlinks WHERE code = ?")
      .bind("docs")
      .first<{ clicks: number; last_clicked_at: string | null }>();
    expect(docsRow?.clicks).toBe(2);
    expect(docsRow?.last_clicked_at).toBeTruthy();
  });

  it("returns null for missing/disabled links and 410 for expired links", async () => {
    const db = createD1Adapter();
    await ensureShortlinksTable(db);
    const ssr = createSsrHarness(db);

    await db
      .prepare(
        "INSERT INTO shortlinks (code, target_url, title, description, status_code, enabled, clicks, expires_at, last_clicked_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?, NULL, ?, ?)",
      )
      .bind(
        "off",
        "https://example.com/off",
        "Off",
        "",
        302,
        0,
        null,
        "2026-01-01T00:00:00.000Z",
        "2026-01-01T00:00:00.000Z",
      )
      .run();

    await db
      .prepare(
        "INSERT INTO shortlinks (code, target_url, title, description, status_code, enabled, clicks, expires_at, last_clicked_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?, NULL, ?, ?)",
      )
      .bind(
        "old",
        "https://example.com/old",
        "Old",
        "",
        302,
        1,
        "2020-01-01T00:00:00.000Z",
        "2020-01-01T00:00:00.000Z",
        "2020-01-01T00:00:00.000Z",
      )
      .run();

    expect(await ssr.resolve("/go/missing")).toBeNull();
    expect(await ssr.resolve("/go/off")).toBeNull();

    const expired = await ssr.resolve("/go/old");
    expect(expired?.rawResponse?.status).toBe(410);
    expect(expired?.rawResponse?.cacheControl).toBe("no-store");
  });
});

describe("shortlinks public redirect API & manifest (R2 static mirror)", () => {
  it("declares workerRoutes, publicReadRoutes, and affectsPublicSite without legacy styles field", () => {
    expect((manifest as { workerRoutes?: string[] }).workerRoutes).toEqual(["/go/", "/s/"]);
    expect((manifest as { affectsPublicSite?: boolean }).affectsPublicSite).toBe(true);
    expect(manifest.serverCapabilities?.routes).toEqual(["/v1/admin/shortlinks", "/v1/shortlinks"]);
    expect(manifest.serverCapabilities?.publicReadRoutes).toEqual(["/v1/shortlinks"]);
    expect("styles" in manifest).toBe(false);
  });

  it("redirects /v1/shortlinks/go/:code (302) and /v1/shortlinks/s/:code (301), increments clicks, and handles 404/410", async () => {
    const db = createD1Adapter();
    await ensureShortlinksTable(db);
    const pub = createPublicTestApp(db);

    await db
      .prepare(
        "INSERT INTO shortlinks (code, target_url, title, description, status_code, enabled, clicks, expires_at, last_clicked_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 0, NULL, NULL, ?, ?)",
      )
      .bind(
        "docs",
        "https://docs.openrin.org/",
        "Docs",
        "",
        302,
        1,
        "2026-01-01T00:00:00.000Z",
        "2026-01-01T00:00:00.000Z",
      )
      .run();

    await db
      .prepare(
        "INSERT INTO shortlinks (code, target_url, title, description, status_code, enabled, clicks, expires_at, last_clicked_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 0, NULL, NULL, ?, ?)",
      )
      .bind(
        "gh",
        "https://github.com/openRin/Rin",
        "GitHub",
        "",
        301,
        1,
        "2026-01-01T00:00:00.000Z",
        "2026-01-01T00:00:00.000Z",
      )
      .run();

    await db
      .prepare(
        "INSERT INTO shortlinks (code, target_url, title, description, status_code, enabled, clicks, expires_at, last_clicked_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 0, NULL, NULL, ?, ?)",
      )
      .bind(
        "off",
        "https://example.com/off",
        "Off",
        "",
        302,
        0,
        "2026-01-01T00:00:00.000Z",
        "2026-01-01T00:00:00.000Z",
      )
      .run();

    await db
      .prepare(
        "INSERT INTO shortlinks (code, target_url, title, description, status_code, enabled, clicks, expires_at, last_clicked_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?, NULL, ?, ?)",
      )
      .bind(
        "old",
        "https://example.com/old",
        "Old",
        "",
        302,
        1,
        "2020-01-01T00:00:00.000Z",
        "2020-01-01T00:00:00.000Z",
        "2020-01-01T00:00:00.000Z",
      )
      .run();

    const goRes = await pub.request("/go/docs", { redirect: "manual" });
    expect(goRes.status).toBe(302);
    expect(goRes.headers.get("Location")).toBe("https://docs.openrin.org/");
    expect(goRes.headers.get("Cache-Control")).toBe("no-store");
    expect(goRes.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
    expect(goRes.headers.get("X-Rin-Skip-D1-Bookmark")).toBe("1");

    const sRes = await pub.request("/s/gh", { redirect: "manual" });
    expect(sRes.status).toBe(301);
    expect(sRes.headers.get("Location")).toBe("https://github.com/openRin/Rin");
    expect(sRes.headers.get("Cache-Control")).toBe("no-store");
    expect(sRes.headers.get("X-Rin-Skip-D1-Bookmark")).toBe("1");

    const docsGoViaS = await pub.request("/s/docs", { redirect: "manual" });
    expect(docsGoViaS.status).toBe(302);

    const docsRow = await db
      .prepare("SELECT clicks, last_clicked_at FROM shortlinks WHERE code = ?")
      .bind("docs")
      .first<{ clicks: number; last_clicked_at: string | null }>();
    expect(docsRow?.clicks).toBe(2);
    expect(docsRow?.last_clicked_at).toBeTruthy();

    const missingRes = await pub.request("/go/missing", { redirect: "manual" });
    expect(missingRes.status).toBe(404);
    expect(missingRes.headers.get("Cache-Control")).toBe("no-store");

    const disabledRes = await pub.request("/s/off", { redirect: "manual" });
    expect(disabledRes.status).toBe(404);
    expect(disabledRes.headers.get("Cache-Control")).toBe("no-store");

    const invalidCodeRes = await pub.request("/go/bad%2Fcode", { redirect: "manual" });
    expect(invalidCodeRes.status).toBe(404);

    const expiredRes = await pub.request("/go/old", { redirect: "manual" });
    expect(expiredRes.status).toBe(410);
    expect(expiredRes.headers.get("Cache-Control")).toBe("no-store");
    expect(expiredRes.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
    expect(expiredRes.headers.get("X-Rin-Skip-D1-Bookmark")).toBe("1");
  });
});

describe("shortlinks admin REST API", () => {
  it("enforces site:manage authentication on admin routes", async () => {
    const db = createD1Adapter();
    expect((await createAdminTestApp(db, null).request("/")).status).toBe(401);
    expect((await createAdminTestApp(db, "user").request("/")).status).toBe(403);
  });

  it("supports create, duplicate 409, XSS scheme rejection, list/search/pagination, update, delete", async () => {
    const db = createD1Adapter();
    const api = createAdminTestApp(db);

    const badUrlRes = await api.request("/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: "xss", targetUrl: "javascript:alert(1)" }),
    });
    expect(badUrlRes.status).toBe(400);

    const createRes = await api.request("/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: "rin",
        targetUrl: "https://openrin.org",
        title: "OpenRin Home",
        statusCode: 301,
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { id: number; code: string; statusCode: number };
    expect(created.code).toBe("rin");
    expect(created.statusCode).toBe(301);

    const dupRes = await api.request("/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: "rin", targetUrl: "https://example.com" }),
    });
    expect(dupRes.status).toBe(409);

    const autoRes = await api.request("/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ targetUrl: "https://docs.openrin.org", title: "Docs" }),
    });
    expect(autoRes.status).toBe(201);
    const autoCreated = (await autoRes.json()) as { code: string };
    expect(autoCreated.code.length).toBe(6);

    const searchRes = await api.request("/?q=OpenRin%20Home&limit=1&offset=0");
    expect(searchRes.status).toBe(200);
    const searchJson = (await searchRes.json()) as {
      items: Array<{ code: string }>;
      total: number;
    };
    expect(searchJson.total).toBe(1);
    expect(searchJson.items[0]?.code).toBe("rin");

    const pagedRes = await api.request("/?q=openrin&limit=1&offset=0");
    const pagedJson = (await pagedRes.json()) as { items: Array<{ code: string }>; total: number };
    expect(pagedJson.total).toBe(2);
    expect(pagedJson.items.length).toBe(1);

    const updateRes = await api.request(`/${created.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: false, statusCode: 302 }),
    });
    expect(updateRes.status).toBe(200);
    const updated = (await updateRes.json()) as { enabled: boolean; statusCode: number };
    expect(updated.enabled).toBe(false);
    expect(updated.statusCode).toBe(302);

    const filterRes = await api.request("/?enabled=false");
    const filterJson = (await filterRes.json()) as { total: number };
    expect(filterJson.total).toBe(1);

    const delRes = await api.request(`/${created.id}`, { method: "DELETE" });
    expect(delRes.status).toBe(200);
    const delMissing = await api.request(`/${created.id}`, { method: "DELETE" });
    expect(delMissing.status).toBe(404);
  });
});

describe("shortlinks MCP tools", () => {
  it("lists, creates, rejects unsafe URLs, and deletes shortlinks", async () => {
    const db = createD1Adapter();
    const mcp = createMcpHarness(db);

    expect(mcp.names().sort()).toEqual(["create_shortlink", "delete_shortlink", "list_shortlinks"]);

    const bad = await mcp.call("create_shortlink", { targetUrl: "javascript:alert(1)" });
    expect(bad?.isError).toBe(true);

    const created = await mcp.call("create_shortlink", {
      code: "mcp-link",
      targetUrl: "https://openrin.org/mcp",
      title: "MCP Link",
    });
    expect(created?.isError).toBeUndefined();
    expect(created?.mutated).toBe(true);
    const item = created?.data as { id: number; code: string };
    expect(item.code).toBe("mcp-link");

    const listed = await mcp.call("list_shortlinks", { limit: 10, offset: 0 });
    expect((listed!.data as { total: number }).total).toBe(1);

    const deleted = await mcp.call("delete_shortlink", { id: item.id });
    expect(deleted?.mutated).toBe(true);

    const afterDelete = await mcp.call("list_shortlinks", { limit: 10, offset: 0 });
    expect((afterDelete!.data as { total: number }).total).toBe(0);
  });

  it("redirects and lists with zero DDL statements when D1 cannot write", async () => {
    const db = createD1Adapter();
    await ensureShortlinksTable(db);
    await db
      .prepare(
        "INSERT INTO shortlinks (code, target_url, title, description, status_code, enabled, clicks, expires_at, last_clicked_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 0, NULL, NULL, ?, ?)",
      )
      .bind(
        "ro",
        "https://docs.openrin.org/",
        "ReadOnly",
        "",
        302,
        1,
        "2026-01-01T00:00:00.000Z",
        "2026-01-01T00:00:00.000Z",
      )
      .run();

    const writeSqls: string[] = [];
    const readOnlyDb = {
      prepare(sql: string) {
        const inner = db.prepare(sql);
        const isWrite = /^\s*(CREATE|ALTER|DROP|INSERT|UPDATE|DELETE|REPLACE)\b/i.test(sql);
        const wrap = (stmt: unknown): unknown => {
          const s = stmt as {
            bind: (...args: unknown[]) => unknown;
            first: () => Promise<unknown>;
            all: () => Promise<unknown>;
            run: () => Promise<unknown>;
          };
          return {
            _raw: s,
            bind: (...args: unknown[]) => wrap(s.bind(...args)),
            first: () => s.first(),
            all: () => s.all(),
            run: async () => {
              if (isWrite) {
                writeSqls.push(sql);
                throw new Error("D1_ERROR: daily row write limit exceeded");
              }
              return s.run();
            },
          };
        };
        return wrap(inner);
      },
      batch: (stmts: Array<{ _raw: unknown }>) => db.batch(stmts.map((s) => s._raw) as never),
    };

    const origWarn = console.warn;
    console.warn = () => {};
    try {
      const pub = createPublicTestApp(readOnlyDb as never);
      const goRes = await pub.request("/go/ro", { redirect: "manual" });
      expect(goRes.status).toBe(302);
      expect(goRes.headers.get("Location")).toBe("https://docs.openrin.org/");
      expect(writeSqls.some((s) => /CREATE|ALTER|DROP/i.test(s))).toBe(false);

      const { createShortlinksRoutes } = await import("../server/routes.ts");
      const { Router } = await import("@openrin/contracts/router");
      const admin = new Router();
      admin.use("*", async (c, next) => {
        const ctx = c as unknown as { set: (k: string, v: unknown) => void };
        ctx.set("user", { id: 1, role: "admin" });
        ctx.set("rawDb", readOnlyDb);
        await next();
      });
      admin.route("/", createShortlinksRoutes() as never);
      const listRes = await admin.request("/");
      expect(listRes.status).toBe(200);
      const listJson = (await listRes.json()) as { items: Array<{ code: string }> };
      expect(listJson.items.some((i) => i.code === "ro")).toBe(true);
    } finally {
      console.warn = origWarn;
    }
  });

  it("list_shortlinks performs zero DDL on both cold and warm DBs and returns empty page when table is missing", async () => {
    const createSpyDb = (inner: RinD1Database) => {
      const ddlSqls: string[] = [];
      const rawMap = new WeakMap<
        RinD1PreparedStatement,
        { raw: RinD1PreparedStatement; sql: string }
      >();
      const wrapStmt = (stmt: RinD1PreparedStatement, sql: string): RinD1PreparedStatement => {
        const wrappedStmt = {
          bind: (...args: unknown[]) => wrapStmt(stmt.bind(...args), sql),
          first: () => stmt.first(),
          all: () => stmt.all(),
          run: () => {
            if (/^\s*(CREATE|ALTER|DROP|PRAGMA)\b/i.test(sql)) ddlSqls.push(sql);
            return stmt.run();
          },
        } as unknown as RinD1PreparedStatement;
        rawMap.set(wrappedStmt, { raw: stmt, sql });
        return wrappedStmt;
      };
      const wrapped = {
        prepare: (sql: string) => {
          if (/^\s*(CREATE|ALTER|DROP|PRAGMA)\b/i.test(sql)) ddlSqls.push(sql);
          return wrapStmt(inner.prepare(sql), sql);
        },
        batch: (stmts: RinD1PreparedStatement[]) => {
          const unwrapped = stmts.map((s) => {
            const entry = rawMap.get(s);
            if (entry) {
              if (/^\s*(CREATE|ALTER|DROP|PRAGMA)\b/i.test(entry.sql)) ddlSqls.push(entry.sql);
              return entry.raw;
            }
            return s;
          });
          return inner.batch(unwrapped);
        },
      } as unknown as RinD1Database;
      return { wrapped, ddlSqls };
    };

    // Case 1: Fresh empty cold DB — zero DDL, returns empty list/page with requested limit/offset.
    const coldBase = createD1Adapter();
    const coldSpy = createSpyDb(coldBase);
    const coldMcp = createMcpHarness(coldSpy.wrapped);
    const coldResult = await coldMcp.call("list_shortlinks", { limit: 10, offset: 5 });
    expect(coldResult).toBeTruthy();
    expect(coldResult!.isError).toBeUndefined();
    expect(coldResult!.data).toEqual({ items: [], total: 0, limit: 10, offset: 5 });
    expect(coldSpy.ddlSqls).toEqual([]);

    const coldTable = await coldBase
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'shortlinks'")
      .first<{ name: string }>();
    expect(coldTable).toBeNull();

    // Case 2: Warm DB via a brand-new wrapper (not in ensuredDbs WeakSet) — zero DDL.
    await ensureShortlinksTable(coldBase);
    await coldBase
      .prepare(
        "INSERT INTO shortlinks (code, target_url, title, description, status_code, enabled, clicks, expires_at, last_clicked_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 0, NULL, NULL, ?, ?)",
      )
      .bind(
        "warm",
        "https://openrin.org/warm",
        "Warm",
        "",
        302,
        1,
        "2026-01-01T00:00:00.000Z",
        "2026-01-01T00:00:00.000Z",
      )
      .run();
    const warmSpy = createSpyDb(coldBase);
    const warmMcp = createMcpHarness(warmSpy.wrapped);
    const warmResult = await warmMcp.call("list_shortlinks", { limit: 10, offset: 0 });
    expect(warmResult).toBeTruthy();
    expect(warmResult!.isError).toBeUndefined();
    expect((warmResult!.data as { items: Array<{ code: string }>; total: number }).total).toBe(1);
    expect((warmResult!.data as { items: Array<{ code: string }> }).items[0]?.code).toBe("warm");
    expect(warmSpy.ddlSqls).toEqual([]);

    // Case 3: Non-missing schema error is still surfaced rather than masked.
    const failingDb = {
      prepare: () => ({
        bind: () => ({
          first: async () => {
            throw new Error("unexpected D1 network error");
          },
          all: async () => {
            throw new Error("unexpected D1 network error");
          },
          run: async () => {
            throw new Error("unexpected D1 network error");
          },
        }),
      }),
      batch: async () => {
        throw new Error("unexpected D1 network error");
      },
    } as unknown as RinD1Database;
    const failingMcp = createMcpHarness(failingDb);
    await expect(failingMcp.call("list_shortlinks", { limit: 10, offset: 0 })).rejects.toThrow(
      "unexpected D1 network error",
    );
  });
});

describe("shortlinks zero-DDL reads, error causes, waitUntil, and quota degradation", () => {
  it("walks err.cause chain up to depth 5 in schema and quota error helpers", () => {
    const missingRoot = new Error("no such table: shortlinks");
    const depth4Missing = new Error("l4", {
      cause: new Error("l3", {
        cause: new Error("l2", {
          cause: new Error("l1", { cause: missingRoot }),
        }),
      }),
    });
    const depth5Missing = new Error("l5", { cause: depth4Missing });
    expect(isMissingShortlinksSchemaError(missingRoot)).toBe(true);
    expect(isMissingShortlinksSchemaError(depth4Missing)).toBe(true);
    expect(isMissingShortlinksSchemaError(depth5Missing)).toBe(false);

    const quotaRoot = new Error("D1_ERROR: daily row write limit exceeded");
    const wrappedQuota = new Error("query failed", {
      cause: new Error("driver error", { cause: quotaRoot }),
    });
    const readonlyRoot = new Error("SQLITE_READONLY: attempt to write a readonly database");
    expect(isD1ReadOnlyOrQuotaError(wrappedQuota)).toBe(true);
    expect(isD1ReadOnlyOrQuotaError(new Error("wrap", { cause: readonlyRoot }))).toBe(true);
    expect(isD1ReadOnlyOrQuotaError(missingRoot)).toBe(false);
    expect(isD1ReadOnlyOrQuotaError(new Error("UNIQUE constraint failed"))).toBe(false);

    const cyclic: { message: string; cause?: unknown } = { message: "generic" };
    cyclic.cause = cyclic;
    expect(isMissingShortlinksSchemaError(cyclic)).toBe(false);
    expect(isD1ReadOnlyOrQuotaError(cyclic)).toBe(false);
  });

  it("returns not_found / null / empty list with zero DDL or PRAGMA on a cold read-only D1", async () => {
    const coldDb = createD1Adapter();
    const ddlOrPragmaSqls: string[] = [];
    const wrapStmt = (stmt: RinD1PreparedStatement, sql: string): RinD1PreparedStatement =>
      ({
        _raw: stmt,
        bind: (...args: unknown[]) => wrapStmt(stmt.bind(...args), sql),
        first: () => {
          if (/^\s*(CREATE|ALTER|DROP|PRAGMA)\b/i.test(sql)) ddlOrPragmaSqls.push(sql);
          return stmt.first();
        },
        all: () => {
          if (/^\s*(CREATE|ALTER|DROP|PRAGMA)\b/i.test(sql)) ddlOrPragmaSqls.push(sql);
          return stmt.all();
        },
        run: () => {
          if (/^\s*(CREATE|ALTER|DROP|PRAGMA|INSERT|UPDATE|DELETE)\b/i.test(sql)) {
            ddlOrPragmaSqls.push(sql);
            throw new Error("attempt to write a readonly database");
          }
          return stmt.run();
        },
      }) as unknown as RinD1PreparedStatement;

    const spyDb = {
      prepare: (sql: string) => {
        if (/^\s*(CREATE|ALTER|DROP|PRAGMA)\b/i.test(sql)) {
          ddlOrPragmaSqls.push(sql);
        }
        return wrapStmt(coldDb.prepare(sql), sql);
      },
      batch: (stmts: Array<{ _raw?: RinD1PreparedStatement }>) =>
        coldDb.batch(stmts.map((s) => s._raw ?? (s as unknown as RinD1PreparedStatement))),
    } as unknown as RinD1Database;

    expect(await resolveShortlinkRedirect(spyDb, "missing")).toEqual({ kind: "not_found" });

    const ssr = createSsrHarness(spyDb);
    expect(await ssr.resolve("/go/missing")).toBeNull();

    const pub = createPublicTestApp(spyDb);
    const pubRes = await pub.request("/go/missing", { redirect: "manual" });
    expect(pubRes.status).toBe(404);

    const admin = createAdminTestApp(spyDb);
    const listRes = await admin.request("/?limit=10&offset=5");
    expect(listRes.status).toBe(200);
    expect(await listRes.json()).toEqual({ items: [], total: 0, limit: 10, offset: 5 });

    expect(ddlOrPragmaSqls).toEqual([]);
  });

  it("tracks clicks non-blockingly via execCtx.waitUntil and swallows D1 write/quota errors", async () => {
    const db = createD1Adapter();
    await ensureShortlinksTable(db);
    await db
      .prepare(
        "INSERT INTO shortlinks (code, target_url, title, description, status_code, enabled, clicks, expires_at, last_clicked_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 0, NULL, NULL, ?, ?)",
      )
      .bind(
        "fast",
        "https://openrin.org/fast",
        "Fast",
        "",
        302,
        1,
        "2026-01-01T00:00:00.000Z",
        "2026-01-01T00:00:00.000Z",
      )
      .run();

    let releaseClickWrite!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseClickWrite = resolve;
    });
    let clickStarted = false;

    const delayedClickDb = {
      prepare(sql: string) {
        const inner = db.prepare(sql);
        const isUpdate = /^\s*UPDATE\b/i.test(sql);
        const wrap = (stmt: RinD1PreparedStatement): RinD1PreparedStatement =>
          ({
            bind: (...args: unknown[]) => wrap(stmt.bind(...args)),
            first: () => stmt.first(),
            all: () => stmt.all(),
            run: async () => {
              if (isUpdate) {
                clickStarted = true;
                await gate;
              }
              return stmt.run();
            },
          }) as unknown as RinD1PreparedStatement;
        return wrap(inner);
      },
      batch: (stmts: RinD1PreparedStatement[]) => db.batch(stmts),
    } as unknown as RinD1Database;

    const pending: Promise<unknown>[] = [];
    const execCtx: ShortlinkExecContext = {
      waitUntil(promise) {
        pending.push(promise);
      },
    };

    // Direct call resolves immediately while UPDATE is still blocked on gate.
    const direct = await resolveShortlinkRedirect(delayedClickDb, "fast", execCtx);
    expect(direct).toEqual({
      kind: "redirect",
      code: "fast",
      status: 302,
      location: "https://openrin.org/fast",
    });
    expect(pending.length).toBe(1);
    expect(clickStarted).toBe(true);

    // Public route and SSR also delegate click tracking to waitUntil.
    const pub = createPublicTestApp(delayedClickDb);
    const pubRes = await pub.request("/go/fast", { redirect: "manual" }, execCtx);
    expect(pubRes.status).toBe(302);
    expect(pending.length).toBe(2);

    const ssr = createSsrHarness(delayedClickDb, execCtx);
    const ssrRes = await ssr.resolve("/s/fast");
    expect(ssrRes?.rawResponse?.status).toBe(302);
    expect(pending.length).toBe(3);

    releaseClickWrite();
    await Promise.all(pending);

    const row = await db
      .prepare("SELECT clicks FROM shortlinks WHERE code = ?")
      .bind("fast")
      .first<{ clicks: number }>();
    expect(row?.clicks).toBe(3);

    // Quota error wrapped in cause inside waitUntil resolves cleanly without rejecting.
    const quotaClickDb = {
      prepare(sql: string) {
        const inner = db.prepare(sql);
        const isUpdate = /^\s*UPDATE\b/i.test(sql);
        const wrap = (stmt: RinD1PreparedStatement): RinD1PreparedStatement =>
          ({
            bind: (...args: unknown[]) => wrap(stmt.bind(...args)),
            first: () => stmt.first(),
            all: () => stmt.all(),
            run: async () => {
              if (isUpdate) {
                throw new Error("write failed", {
                  cause: new Error("D1_ERROR: daily row write limit exceeded"),
                });
              }
              return stmt.run();
            },
          }) as unknown as RinD1PreparedStatement;
        return wrap(inner);
      },
    } as unknown as RinD1Database;

    const failedTasks: Promise<unknown>[] = [];
    const origWarn = console.warn;
    console.warn = () => {};
    try {
      const res = await resolveShortlinkRedirect(quotaClickDb, "fast", {
        waitUntil: (p) => failedTasks.push(p),
      });
      expect(res.kind).toBe("redirect");
      await expect(Promise.all(failedTasks)).resolves.toBeDefined();
    } finally {
      console.warn = origWarn;
    }
  });

  it("degrades admin write routes to 503 with X-Rin-Degraded and skipD1Bookmark on D1 quota/read-only errors", async () => {
    const db = createD1Adapter();
    await ensureShortlinksTable(db);
    await db
      .prepare(
        "INSERT INTO shortlinks (code, target_url, title, description, status_code, enabled, clicks, expires_at, last_clicked_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 0, NULL, NULL, ?, ?)",
      )
      .bind(
        "existing",
        "https://openrin.org/",
        "Existing",
        "",
        302,
        1,
        "2026-01-01T00:00:00.000Z",
        "2026-01-01T00:00:00.000Z",
      )
      .run();

    const makeFailingDb = (errFactory: () => Error): RinD1Database => {
      const wrap = (stmt: RinD1PreparedStatement, sql: string): RinD1PreparedStatement =>
        ({
          bind: (...args: unknown[]) => wrap(stmt.bind(...args), sql),
          first: async () => {
            if (/^\s*(INSERT|UPDATE|DELETE|CREATE|ALTER|DROP)\b/i.test(sql)) {
              throw errFactory();
            }
            return stmt.first();
          },
          all: () => stmt.all(),
          run: async () => {
            if (/^\s*(INSERT|UPDATE|DELETE|CREATE|ALTER|DROP)\b/i.test(sql)) {
              throw errFactory();
            }
            return stmt.run();
          },
        }) as unknown as RinD1PreparedStatement;
      return {
        prepare: (sql: string) => wrap(db.prepare(sql), sql),
        batch: async () => {
          throw errFactory();
        },
      } as unknown as RinD1Database;
    };

    const quotaAdmin = createAdminTestApp(
      makeFailingDb(
        () =>
          new Error("D1 wrapper", {
            cause: new Error("D1_ERROR: daily row write limit exceeded"),
          }),
      ),
    );

    const origWarn = console.warn;
    console.warn = () => {};
    try {
      const postRes = await quotaAdmin.request("/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: "new1", targetUrl: "https://example.com" }),
      });
      expect(postRes.status).toBe(503);
      expect(postRes.headers.get("X-Rin-Degraded")).toBe("d1-write-quota");
      expect(postRes.headers.get("X-Rin-Skip-D1-Bookmark")).toBe("1");

      const putRes = await quotaAdmin.request("/1", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: false }),
      });
      expect(putRes.status).toBe(503);
      expect(putRes.headers.get("X-Rin-Degraded")).toBe("d1-write-quota");
      expect(putRes.headers.get("X-Rin-Skip-D1-Bookmark")).toBe("1");

      const delRes = await quotaAdmin.request("/1", { method: "DELETE" });
      expect(delRes.status).toBe(503);
      expect(delRes.headers.get("X-Rin-Degraded")).toBe("d1-write-quota");
      expect(delRes.headers.get("X-Rin-Skip-D1-Bookmark")).toBe("1");

      // Non-quota unexpected error must not be masked as d1-write-quota.
      const unexpectedAdmin = createAdminTestApp(
        makeFailingDb(() => new Error("unexpected socket reset")),
      );
      const errRes = await unexpectedAdmin.request("/1", { method: "DELETE" });
      expect(errRes.status).toBe(500);
      expect(errRes.headers.get("X-Rin-Degraded")).toBeNull();
    } finally {
      console.warn = origWarn;
    }
  });
});
