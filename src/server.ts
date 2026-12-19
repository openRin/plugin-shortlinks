import { defineServerPlugin, type McpService } from "@openrin/plugin-kernel/server";
import { SHORTLINKS_MIGRATIONS, SHORTLINKS_OWNED_TABLES } from "./migrations.ts";
import { registerShortlinksServerErrors } from "./server/errors.ts";
import { registerShortlinksMcpTools } from "./server/mcp.ts";

registerShortlinksServerErrors();

export const shortlinksServerPlugin = defineServerPlugin({
  id: "shortlinks",
  name: "Edge Short Links",
  description:
    "Edge URL shortener plugin (/go/:code, /s/:code) with click stats, expiration, and MCP tools",
  version: "1.0.0",
  defaultEnabled: true,
  inject: { required: ["router"], optional: ["mcp"] },
  migrations: SHORTLINKS_MIGRATIONS,
  ownedTables: SHORTLINKS_OWNED_TABLES,
  apply(ctx) {
    registerShortlinksServerErrors();
    const router = ctx.require("router");
    ctx.onDispose(
      router.lazy("/v1/admin/shortlinks", () =>
        import("./server/routes.ts").then((m) => m.createShortlinksRoutes()),
      ),
    );
    ctx.onDispose(
      router.lazy("/v1/shortlinks", () =>
        import("./server/routes.ts").then((m) => m.createShortlinksPublicRoutes()),
      ),
    );

    const mcpService: McpService | undefined =
      typeof ctx.service === "function" ? ctx.service("mcp") : undefined;

    if (mcpService) {
      for (const dispose of registerShortlinksMcpTools(mcpService)) {
        ctx.onDispose(dispose);
      }
    } else if (typeof ctx.inject === "function") {
      ctx.inject(["mcp"], (mcpCtx) => {
        const mcp = mcpCtx.require("mcp");
        for (const dispose of registerShortlinksMcpTools(mcp)) {
          mcpCtx.onDispose(dispose);
        }
      });
    }
  },
});

export default shortlinksServerPlugin;
