# AGENTS.md — `@openrin/plugin-shortlinks`

Standalone official OpenRin plugin (`openRin/plugin-shortlinks`) providing edge short link redirects (`/go/:code`, `/s/:code`), click stats, expiration control, Admin UI, and MCP tools.

## Commands

- `bun install` — install dependencies against published `@openrin/*` `1.0.1` packages.
- `bun run check` — strict TypeScript check (`tsc --noEmit`).
- `bun test` — run unit and integration tests using `bun:sqlite`.

## Conventions

- **Manifest**: `manifestVersion: 2`, `id: "shortlinks"`, `kind: "plugin"`, `ownedTables: ["shortlinks"]`.
- **Security**: Only `http:` and `https:` redirect targets are accepted; codes must match `/^[a-zA-Z0-9_-]{1,64}$/`. Redirect responses always send `Cache-Control: no-store`.
- **Cache Scope**: Non-SSR admin mutations call `setCacheScope(c, "none")` and `skipD1Bookmark(c)`.
- **Styling**: Pure `.less` consuming global `var(--rin-*)` tokens directly. Never `@import "@openrin/ui/styles/*.less"`, never use Tailwind, and never use decorative left borders.
- **UI**: Follow the dynamic-height list first-screen rule (nothing below `<AdminPagination>`), use `RinDialog` for create/edit forms, and keep primary code/title readable on narrow screens.
- **i18n**: Keep all 4-locale dictionaries (`en`, `zh-CN`, `zh-TW`, `ja`) in `src/i18n/dictionaries/` with compile-time parity checks; register server errors in `src/server/errors.ts`.
- **Docs**: Keep exact H1 parity (`# 边缘短链` / `# Edge Short Links`).
- **Workers**: No Node-only APIs in `src/` outside `src/__tests__/`; no `waitUntil`.
