import type { Disposer } from "@openrin/plugin-kernel";
import type { McpService } from "@openrin/plugin-kernel/server";
import { createShortlink, deleteShortlink, listShortlinks } from "../lib/queries.ts";
import {
  isValidShortlinkCode,
  normalizeExpiresAt,
  normalizeStatusCode,
  normalizeTargetUrl,
  SHORTLINK_DEFAULT_PAGE_SIZE,
  SHORTLINK_MAX_PAGE_SIZE,
} from "../lib/types.ts";
import { ensureShortlinksTable, isMissingShortlinksSchemaError } from "../migrations.ts";

function asOptionalString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function asOptionalBoolean(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

function asOptionalPositiveInt(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) return null;
  return value;
}

function asLimit(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return SHORTLINK_DEFAULT_PAGE_SIZE;
  }
  return Math.min(SHORTLINK_MAX_PAGE_SIZE, Math.floor(value));
}

function asOffset(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return 0;
  return Math.floor(value);
}

export function registerShortlinksMcpTools(mcp: McpService): Disposer[] {
  const disposers: Disposer[] = [];

  disposers.push(
    mcp.registerTool({
      name: "list_shortlinks",
      description: "List edge short links with pagination, search, and status filter.",
      mutating: false,
      anyPermissions: ["site:manage"],
      inputSchema: {
        type: "object",
        properties: {
          limit: {
            type: "integer",
            minimum: 1,
            maximum: SHORTLINK_MAX_PAGE_SIZE,
            default: SHORTLINK_DEFAULT_PAGE_SIZE,
            description: "Maximum number of short links to return.",
          },
          offset: {
            type: "integer",
            minimum: 0,
            default: 0,
            description: "Pagination offset.",
          },
          q: {
            type: "string",
            description: "Optional search query matching code, target URL, or title.",
          },
          enabled: {
            type: "boolean",
            description: "Optional filter by enabled status.",
          },
        },
        additionalProperties: false,
      },
      async execute(args, ctx) {
        const limit = asLimit(args.limit);
        const offset = asOffset(args.offset);
        try {
          const result = await listShortlinks(ctx.rawDb, {
            limit,
            offset,
            q: asOptionalString(args.q),
            enabled: asOptionalBoolean(args.enabled),
          });
          return { data: result };
        } catch (err) {
          if (isMissingShortlinksSchemaError(err)) {
            return { data: { items: [], total: 0, limit, offset } };
          }
          throw err;
        }
      },
    }),
  );

  disposers.push(
    mcp.registerTool({
      name: "create_shortlink",
      description: "Create a new edge short link (/go/:code and /s/:code).",
      mutating: true,
      anyPermissions: ["site:manage"],
      inputSchema: {
        type: "object",
        required: ["targetUrl"],
        properties: {
          targetUrl: {
            type: "string",
            description: "Destination URL (http:// or https:// only).",
          },
          code: {
            type: "string",
            description: "Optional custom short code (1-64 chars: a-z, A-Z, 0-9, -, _).",
          },
          title: {
            type: "string",
            description: "Optional human-readable title.",
          },
          description: {
            type: "string",
            description: "Optional note or description.",
          },
          statusCode: {
            type: "integer",
            enum: [301, 302],
            default: 302,
            description: "HTTP redirect status code (301 or 302).",
          },
          enabled: {
            type: "boolean",
            default: true,
            description: "Whether the short link is active immediately.",
          },
          expiresAt: {
            type: "string",
            nullable: true,
            description: "Optional ISO-8601 expiration timestamp.",
          },
        },
        additionalProperties: false,
      },
      async execute(args, ctx) {
        const rawTarget = asOptionalString(args.targetUrl) ?? "";
        const targetUrl = normalizeTargetUrl(rawTarget);
        if (!targetUrl) {
          return {
            isError: true,
            data: { error: "Target URL must be a valid http:// or https:// address." },
          };
        }

        const rawCode = asOptionalString(args.code)?.trim();
        if (rawCode && !isValidShortlinkCode(rawCode)) {
          return {
            isError: true,
            data: {
              error:
                "Short code may only contain letters, numbers, hyphens, and underscores (1-64 chars).",
            },
          };
        }

        const expiresRaw = args.expiresAt === null ? null : asOptionalString(args.expiresAt);
        const expires = normalizeExpiresAt(expiresRaw);
        if (!expires.ok) {
          return {
            isError: true,
            data: { error: "expiresAt must be a valid ISO-8601 date/time." },
          };
        }

        const statusRaw = typeof args.statusCode === "number" ? args.statusCode : undefined;
        await ensureShortlinksTable(ctx.rawDb);

        const created = await createShortlink(ctx.rawDb, {
          code: rawCode || undefined,
          targetUrl,
          title: (asOptionalString(args.title) ?? "").trim(),
          description: (asOptionalString(args.description) ?? "").trim(),
          statusCode: normalizeStatusCode(statusRaw),
          enabled: asOptionalBoolean(args.enabled) ?? true,
          expiresAt: expires.value,
        });

        if (!created.ok) {
          return {
            isError: true,
            data: { error: "A short link with this code already exists." },
          };
        }

        return {
          data: created.item,
          mutated: true,
          cacheScope: "none",
        };
      },
    }),
  );

  disposers.push(
    mcp.registerTool({
      name: "delete_shortlink",
      description: "Delete an edge short link by ID.",
      mutating: true,
      anyPermissions: ["site:manage"],
      inputSchema: {
        type: "object",
        required: ["id"],
        properties: {
          id: {
            type: "integer",
            minimum: 1,
            description: "Numeric ID of the short link to delete.",
          },
        },
        additionalProperties: false,
      },
      async execute(args, ctx) {
        const id = asOptionalPositiveInt(args.id);
        if (id === null) {
          return {
            isError: true,
            data: { error: "id must be a positive integer." },
          };
        }

        await ensureShortlinksTable(ctx.rawDb);
        const deleted = await deleteShortlink(ctx.rawDb, id);
        if (!deleted) {
          return {
            isError: true,
            data: { error: "Short link not found." },
          };
        }

        return {
          data: { ok: true, id },
          mutated: true,
          cacheScope: "none",
        };
      },
    }),
  );

  return disposers;
}
