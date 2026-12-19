/** @jsxImportSource @openrin/jsx */
import { defineSsrPlugin, type SsrRegistryService } from "@openrin/plugin-kernel/ssr";
import { getShortlinkByCode, recordShortlinkClick } from "./lib/queries.ts";
import {
  isSafeRedirectUrl,
  isShortlinkExpired,
  isValidShortlinkCode,
} from "./lib/types.ts";
import { ensureShortlinksTable } from "./migrations.ts";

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
        async load({ db }, params) {
          const code = params.code ?? "";
          if (!isValidShortlinkCode(code)) return null;

          await ensureShortlinksTable(db);
          const link = await getShortlinkByCode(db, code);
          if (!link || !link.enabled) return null;

          if (isShortlinkExpired(link.expiresAt)) {
            const headers: Record<string, string> = {
              "X-Robots-Tag": "noindex, nofollow",
            };
            return {
              data: { code: link.code, expired: true },
              rawResponse: {
                body: "Short link has expired",
                contentType: "text/plain; charset=utf-8",
                status: 410,
                cacheControl: "no-store",
                headers,
              },
            };
          }

          if (!isSafeRedirectUrl(link.targetUrl)) {
            return null;
          }

          await recordShortlinkClick(db, link.id);

          const headers: Record<string, string> = {
            Location: link.targetUrl,
            "X-Robots-Tag": "noindex, nofollow",
          };
          return {
            data: { code: link.code, expired: false },
            rawResponse: {
              body: "",
              contentType: "text/plain; charset=utf-8",
              status: link.statusCode === 301 ? 301 : 302,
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
