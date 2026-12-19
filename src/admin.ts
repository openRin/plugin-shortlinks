import { defineAdminPlugin } from "@openrin/plugin-kernel/admin";
import { Link2 } from "lucide-vue-next";
import { loadShortlinksAdminLocale } from "./i18n/admin-async.ts";
import { SHORTLINKS_NAV_LABELS } from "./i18n/index.ts";

export const shortlinksAdminPlugin = defineAdminPlugin({
  id: "shortlinks",
  inject: ["admin"],
  apply(ctx) {
    const admin = ctx.require("admin");

    for (const [locale, label] of Object.entries(SHORTLINKS_NAV_LABELS)) {
      ctx.onDispose(
        admin.addMessages(locale, {
          shortlinks: { nav: label },
        }),
      );
    }

    ctx.onDispose(admin.addLocaleLoader(loadShortlinksAdminLocale));

    ctx.onDispose(
      admin.addRoute({
        path: "/shortlinks",
        name: "shortlinks",
        component: () => import("./admin/ShortlinksPage.vue"),
        meta: {
          titleKey: "shortlinks.nav",
          permission: "site:manage",
          skeleton: "list",
        },
      }),
    );

    ctx.onDispose(
      admin.addNavItem({
        id: "shortlinks",
        labelKey: "shortlinks.nav",
        to: "/shortlinks",
        icon: Link2,
        section: "content",
        order: 35,
        permission: "site:manage",
        featureId: "shortlinks",
      }),
    );
  },
});

export default shortlinksAdminPlugin;
