import * as v from "@openrin/contracts/validate";

export const SHORTLINK_CODE_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;
export const SHORTLINK_MAX_CODE_LENGTH = 64;
export const SHORTLINK_MAX_URL_LENGTH = 2048;
export const SHORTLINK_MAX_TITLE_LENGTH = 200;
export const SHORTLINK_MAX_DESCRIPTION_LENGTH = 500;
export const SHORTLINK_DEFAULT_PAGE_SIZE = 20;
export const SHORTLINK_MAX_PAGE_SIZE = 100;
export const SHORTLINK_AUTO_CODE_LENGTH = 6;

const AUTO_CODE_ALPHABET = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

export type ShortlinkStatusCode = 301 | 302;

export interface ShortlinkDTO {
  readonly id: number;
  readonly code: string;
  readonly targetUrl: string;
  readonly title: string;
  readonly description: string;
  readonly statusCode: ShortlinkStatusCode;
  readonly enabled: boolean;
  readonly clicks: number;
  readonly expiresAt: string | null;
  readonly lastClickedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ShortlinkListResponse {
  readonly items: ShortlinkDTO[];
  readonly total: number;
  readonly limit: number;
  readonly offset: number;
}

export interface ShortlinkInputPayload {
  readonly code?: string;
  readonly targetUrl: string;
  readonly title?: string;
  readonly description?: string;
  readonly statusCode?: ShortlinkStatusCode;
  readonly enabled?: boolean;
  readonly expiresAt?: string | null;
}

export interface ShortlinkUpdatePayload {
  readonly code?: string;
  readonly targetUrl?: string;
  readonly title?: string;
  readonly description?: string;
  readonly statusCode?: ShortlinkStatusCode;
  readonly enabled?: boolean;
  readonly expiresAt?: string | null;
}

export const CreateShortlinkSchema = v.object({
  code: v.optional(v.string()),
  targetUrl: v.pipe(v.string(), v.minLength(1), v.maxLength(SHORTLINK_MAX_URL_LENGTH)),
  title: v.optional(v.pipe(v.string(), v.maxLength(SHORTLINK_MAX_TITLE_LENGTH))),
  description: v.optional(v.pipe(v.string(), v.maxLength(SHORTLINK_MAX_DESCRIPTION_LENGTH))),
  statusCode: v.optional(v.union([v.literal(301), v.literal(302)])),
  enabled: v.optional(v.boolean()),
  expiresAt: v.optional(v.nullable(v.string())),
});

export const UpdateShortlinkSchema = v.object({
  code: v.optional(v.string()),
  targetUrl: v.optional(v.pipe(v.string(), v.minLength(1), v.maxLength(SHORTLINK_MAX_URL_LENGTH))),
  title: v.optional(v.pipe(v.string(), v.maxLength(SHORTLINK_MAX_TITLE_LENGTH))),
  description: v.optional(v.pipe(v.string(), v.maxLength(SHORTLINK_MAX_DESCRIPTION_LENGTH))),
  statusCode: v.optional(v.union([v.literal(301), v.literal(302)])),
  enabled: v.optional(v.boolean()),
  expiresAt: v.optional(v.nullable(v.string())),
});

export function isValidShortlinkCode(code: string): boolean {
  return SHORTLINK_CODE_REGEX.test(code);
}

export function isSafeRedirectUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > SHORTLINK_MAX_URL_LENGTH) return false;
  if (/[\r\n\0]/.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    if (parsed.username || parsed.password) return false;
    return parsed.hostname.length > 0;
  } catch {
    return false;
  }
}

export function normalizeTargetUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!isSafeRedirectUrl(trimmed)) return null;
  try {
    return new URL(trimmed).toString();
  } catch {
    return null;
  }
}

export function normalizeExpiresAt(
  raw: string | null | undefined,
): { ok: true; value: string | null } | { ok: false } {
  if (raw === undefined || raw === null) return { ok: true, value: null };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: null };
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return { ok: false };
  return { ok: true, value: parsed.toISOString() };
}

export function isShortlinkExpired(expiresAt: string | null, nowMs = Date.now()): boolean {
  if (!expiresAt) return false;
  const ts = new Date(expiresAt).getTime();
  return Number.isFinite(ts) && ts <= nowMs;
}

export function generateShortlinkCode(length = SHORTLINK_AUTO_CODE_LENGTH): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < length; i += 1) {
    out += AUTO_CODE_ALPHABET[bytes[i]! % AUTO_CODE_ALPHABET.length];
  }
  return out;
}

export function normalizeStatusCode(value: number | undefined): ShortlinkStatusCode {
  return value === 301 ? 301 : 302;
}
