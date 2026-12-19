import {
  type AssertExactDictionary,
  type FlattenDictionaryKeys,
  registerTranslations,
} from "@openrin/i18n";
import { shortlinksAdmin as enAdmin } from "./dictionaries/en.ts";
import { shortlinksAdmin as jaAdmin } from "./dictionaries/ja.ts";
import { shortlinksAdmin as zhCNAdmin } from "./dictionaries/zh-CN.ts";
import { shortlinksAdmin as zhTWAdmin } from "./dictionaries/zh-TW.ts";

type _ExactZhCNAdmin = AssertExactDictionary<typeof enAdmin, typeof zhCNAdmin>;
type _ExactZhTWAdmin = AssertExactDictionary<typeof enAdmin, typeof zhTWAdmin>;
type _ExactJaAdmin = AssertExactDictionary<typeof enAdmin, typeof jaAdmin>;
void (null as unknown as _ExactZhCNAdmin | _ExactZhTWAdmin | _ExactJaAdmin);

export type ShortlinksTranslationKey = FlattenDictionaryKeys<typeof enAdmin>;

type ShortlinksKeyMap = {
  readonly [K in ShortlinksTranslationKey]: true;
};

declare module "@openrin/i18n" {
  interface I18nKeyRegistry extends ShortlinksKeyMap {}
}

export const SHORTLINKS_NAV_LABELS: Record<string, string> = {
  en: enAdmin.shortlinks.nav,
  "zh-CN": zhCNAdmin.shortlinks.nav,
  "zh-TW": zhTWAdmin.shortlinks.nav,
  ja: jaAdmin.shortlinks.nav,
};

let registered = false;

export function registerShortlinksI18n(): void {
  if (registered) return;
  registered = true;
  registerTranslations("en", enAdmin);
  registerTranslations("zh-CN", zhCNAdmin);
  registerTranslations("zh-TW", zhTWAdmin);
  registerTranslations("ja", jaAdmin);
}
