/** @jsxImportSource @openrin/jsx */
import { defineSsrPlugin, type SsrRegistryService } from "@openrin/plugin-kernel/ssr";
import { resolveShortlinkRedirect, type ShortlinkExecContext } from "./lib/redirect.ts";
import { isValidShortlinkCode } from "./lib/types.ts";

const SHORTLINK_PATH_REGEX = /^\/(?:go|s)\/([^/]+)$/;

export function matchShortlinkPath(path: string): { code: string } | null {
  const match = path.match(SHORTLINK_PATH_REGEX);
  if (!match?.[1]) return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(match[1]);
  } catch {
    return null;
  }
  if (!isValidShortlinkCode(decoded)) return null;
  return { code: decoded };
}

export const shortlinksSsrPlugin = defineSsrPlugin({
  id: "shortlinks",
  inject: ["ssr"],
  apply(ctx) {
    const ssr = ctx.require("ssr") as SsrRegistryService;

    ctx.onDispose(
      ssr.addPage<{ code: string; expired: boolean }>({
        id: "shortlinks-redirect",
        priority: 10,
        match: matchShortlinkPath,
        async load(ctx, params) {
          const execCtx = (ctx as { execCtx?: ShortlinkExecContext }).execCtx;
          const resolved = await resolveShortlinkRedirect(ctx.db, params.code ?? "", execCtx);
          if (resolved.kind === "not_found") return null;

          if (resolved.kind === "expired") {
            const headers: Record<string, string> = {
              "X-Robots-Tag": "noindex, nofollow",
            };
            return {
              data: { code: resolved.code, expired: true },
              rawResponse: {
                body: "Short link has expired",
                contentType: "text/plain; charset=utf-8",
                status: 410,
                cacheControl: "no-store",
                headers,
              },
            };
          }

          const headers: Record<string, string> = {
            Location: resolved.location,
            "X-Robots-Tag": "noindex, nofollow",
          };
          return {
            data: { code: resolved.code, expired: false },
            rawResponse: {
              body: "",
              contentType: "text/plain; charset=utf-8",
              status: resolved.status,
              cacheControl: "no-store",
              headers,
            },
          };
        },
        render() {
          return null;
        },
      }),
    );
  },
});

export default shortlinksSsrPlugin;
