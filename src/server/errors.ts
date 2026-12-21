import type { SupportedLocale } from "@openrin/contracts/lite";
import type { AssertExactFlatKeys } from "@openrin/i18n";
import { registerServerErrors } from "@openrin/i18n/errors";

const SHORTLINKS_ERRORS_EN = {
  "shortlinks.invalidPayload": "Invalid short link payload",
  "shortlinks.invalidCode":
    "Short code may only contain letters, numbers, hyphens, and underscores (1-64 characters)",
  "shortlinks.invalidUrl": "Target URL must be a valid http:// or https:// address",
  "shortlinks.invalidExpiresAt": "Expiration time must be a valid ISO date/time",
  "shortlinks.invalidId": "Invalid short link ID",
  "shortlinks.duplicateCode": "A short link with this code already exists",
  "shortlinks.notFound": "Short link not found",
} as const;

export type ShortlinksServerErrorKey = keyof typeof SHORTLINKS_ERRORS_EN;

const SHORTLINKS_ERRORS_ZH_CN = {
  "shortlinks.invalidPayload": "短链参数无效",
  "shortlinks.invalidCode": "短码仅支持字母、数字、连字符与下划线（1-64 位）",
  "shortlinks.invalidUrl": "目标链接必须是有效的 http:// 或 https:// 地址",
  "shortlinks.invalidExpiresAt": "过期时间格式无效",
  "shortlinks.invalidId": "短链 ID 无效",
  "shortlinks.duplicateCode": "该短码已存在",
  "shortlinks.notFound": "短链不存在",
} as const;

const SHORTLINKS_ERRORS_ZH_TW = {
  "shortlinks.invalidPayload": "短鏈參數無效",
  "shortlinks.invalidCode": "短碼僅支援字母、數字、連字號與底線（1-64 位）",
  "shortlinks.invalidUrl": "目標連結必須是有效的 http:// 或 https:// 位址",
  "shortlinks.invalidExpiresAt": "過期時間格式無效",
  "shortlinks.invalidId": "短鏈 ID 無效",
  "shortlinks.duplicateCode": "此短碼已存在",
  "shortlinks.notFound": "短鏈不存在",
} as const;

const SHORTLINKS_ERRORS_JA = {
  "shortlinks.invalidPayload": "短縮リンクのパラメータが無効です",
  "shortlinks.invalidCode": "短縮コードは半角英数字・ハイフン・アンダースコアのみ（1〜64文字）",
  "shortlinks.invalidUrl":
    "転送先 URL は有効な http:// または https:// アドレスである必要があります",
  "shortlinks.invalidExpiresAt": "有効期限の日時形式が無効です",
  "shortlinks.invalidId": "短縮リンク ID が無効です",
  "shortlinks.duplicateCode": "この短縮コードは既に存在します",
  "shortlinks.notFound": "短縮リンクが見つかりません",
} as const;

type _AssertZhCnErrors = AssertExactFlatKeys<
  typeof SHORTLINKS_ERRORS_EN,
  typeof SHORTLINKS_ERRORS_ZH_CN
>;
type _AssertZhTwErrors = AssertExactFlatKeys<
  typeof SHORTLINKS_ERRORS_EN,
  typeof SHORTLINKS_ERRORS_ZH_TW
>;
type _AssertJaErrors = AssertExactFlatKeys<
  typeof SHORTLINKS_ERRORS_EN,
  typeof SHORTLINKS_ERRORS_JA
>;

export type _ShortlinksServerErrorParityChecked = [
  _AssertZhCnErrors,
  _AssertZhTwErrors,
  _AssertJaErrors,
];

declare module "@openrin/i18n" {
  interface ServerErrorKeyRegistry extends Record<ShortlinksServerErrorKey, true> {}
}

export const SHORTLINKS_SERVER_ERRORS: Record<
  SupportedLocale,
  Record<ShortlinksServerErrorKey, string>
> = {
  en: SHORTLINKS_ERRORS_EN,
  "zh-CN": SHORTLINKS_ERRORS_ZH_CN,
  "zh-TW": SHORTLINKS_ERRORS_ZH_TW,
  ja: SHORTLINKS_ERRORS_JA,
};

let registered = false;

export function registerShortlinksServerErrors(): void {
  if (registered) return;
  registered = true;
  registerServerErrors("en", SHORTLINKS_ERRORS_EN);
  registerServerErrors("zh-CN", SHORTLINKS_ERRORS_ZH_CN);
  registerServerErrors("zh-TW", SHORTLINKS_ERRORS_ZH_TW);
  registerServerErrors("ja", SHORTLINKS_ERRORS_JA);
}
