import type { RinD1Database } from "@openrin/contracts";
import { withShortlinksSchema } from "../migrations.ts";
import { getShortlinkByCode, recordShortlinkClick } from "./queries.ts";
import {
  isSafeRedirectUrl,
  isShortlinkExpired,
  isValidShortlinkCode,
  type ShortlinkStatusCode,
} from "./types.ts";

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
): Promise<ResolveShortlinkResult> {
  if (!isValidShortlinkCode(rawCode)) {
    return { kind: "not_found" };
  }

  const link = await withShortlinksSchema(db, () => getShortlinkByCode(db, rawCode));
  if (!link || !link.enabled) {
    return { kind: "not_found" };
  }

  if (isShortlinkExpired(link.expiresAt)) {
    return { kind: "expired", code: link.code };
  }

  if (!isSafeRedirectUrl(link.targetUrl)) {
    return { kind: "not_found" };
  }

  try {
    await recordShortlinkClick(db, link.id);
  } catch (err) {
    console.warn("[shortlinks] Click tracking skipped (D1 write error):", err);
  }
  return {
    kind: "redirect",
    code: link.code,
    status: link.statusCode === 301 ? 301 : 302,
    location: link.targetUrl,
  };
}
