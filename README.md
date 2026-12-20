# @openrin/plugin-shortlinks

Official OpenRin edge URL shortener plugin serving `/go/:code` and `/s/:code` redirects with click statistics, expiration control, Admin UI, and MCP tools.

## Features

- Dual redirect prefixes (`/go/:code` and `/s/:code`) supporting `302` and `301`.
- Atomic click counting and `last_clicked_at` tracking with `Cache-Control: no-store`.
- Strict `http://` and `https://` redirect validation and URL-safe code enforcement (`/^[a-zA-Z0-9_-]{1,64}$/`).
- Dedicated Vue 3 Admin management page with search, status filter, pagination, one-click copy, and dialog-based create/edit.
- 4-locale plugin-local i18n (`en`, `zh-CN`, `zh-TW`, `ja`).
- Optional MCP tool integration (`list_shortlinks`, `create_shortlink`, `delete_shortlink`).

## Preview

<a href="https://docs.openrin.org/screenshots/plugin-shortlinks-admin.webp"><img src="https://docs.openrin.org/screenshots/plugin-shortlinks-admin-1440w.webp" alt="Edge Short Links admin console with 301/302 status codes, expiration dates, and click counts" /></a>

## Installation

Add to `RIN_PLUGINS` or install from the OpenRin Admin plugin marketplace:

```bash
RIN_PLUGINS="openRin/plugin-shortlinks#main"
```

See bilingual documentation in [docs/zh_CN/index.md](./docs/zh_CN/index.md) and [docs/en_US/index.md](./docs/en_US/index.md).

## Development

```bash
bun install
bun run check
bun test
```

## License

MIT
