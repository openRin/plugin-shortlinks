import type { RinD1Database } from "@openrin/contracts";
import { isD1ReadOnlyOrQuotaError, isMissingShortlinksSchemaError } from "../migrations.ts";
import { getShortlinkByCode, recordShortlinkClick } from "./queries.ts";
import {
  isSafeRedirectUrl,
  isShortlinkExpired,
  isValidShortlinkCode,
  type ShortlinkDTO,
  type ShortlinkStatusCode,
} from "./types.ts";

export interface ShortlinkExecContext {
  readonly waitUntil?: (promise: Promise<unknown>) => void;
}

export type ResolveShortlinkResult =
  | {
      readonly kind: "redirect";
      readonly code: string;
      readonly status: ShortlinkStatusCode;
      readonly location: string;
    }
  | {
      readonly kind: "expired";
      readonly code: string;
    }
  | {
      readonly kind: "not_found";
    };

export async function resolveShortlinkRedirect(
  db: RinD1Database,
  rawCode: string,
  execCtx?: ShortlinkExecContext,
): Promise<ResolveShortlinkResult> {
  if (!isValidShortlinkCode(rawCode)) {
    return { kind: "not_found" };
  }

  let link: ShortlinkDTO | null;
  try {
    link = await getShortlinkByCode(db, rawCode);
  } catch (err) {
    if (isMissingShortlinksSchemaError(err)) {
      return { kind: "not_found" };
    }
    throw err;
  }
  if (!link?.enabled) {
    return { kind: "not_found" };
  }

  if (isShortlinkExpired(link.expiresAt)) {
    return { kind: "expired", code: link.code };
  }

  if (!isSafeRedirectUrl(link.targetUrl)) {
    return { kind: "not_found" };
  }

  const linkId = link.id;
  const trackClick = async () => {
    try {
      await recordShortlinkClick(db, linkId);
    } catch (err) {
      if (isD1ReadOnlyOrQuotaError(err)) {
        console.warn("[shortlinks] Click tracking skipped (D1 write quota/read-only):", err);
        return;
      }
      console.warn("[shortlinks] Click tracking skipped (D1 write error):", err);
    }
  };

  if (typeof execCtx?.waitUntil === "function") {
    // allow-guard:no-wait-until: best-effort non-blocking redirect click counter; errors swallowed and logged
    execCtx.waitUntil(trackClick());
  } else {
    await trackClick();
  }

  return {
    kind: "redirect",
    code: link.code,
    status: link.statusCode === 301 ? 301 : 302,
    location: link.targetUrl,
  };
}
