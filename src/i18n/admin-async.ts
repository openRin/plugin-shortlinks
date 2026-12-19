import type { TranslationSections } from "@openrin/i18n/async";
import type {} from "./index.ts";

export async function loadShortlinksAdminLocale(locale: string): Promise<TranslationSections> {
  switch (locale) {
    case "zh-TW":
      return (await import("./dictionaries/zh-TW.ts")).shortlinksAdmin;
    case "en":
      return (await import("./dictionaries/en.ts")).shortlinksAdmin;
    case "ja":
      return (await import("./dictionaries/ja.ts")).shortlinksAdmin;
    default:
      return (await import("./dictionaries/zh-CN.ts")).shortlinksAdmin;
  }
}
