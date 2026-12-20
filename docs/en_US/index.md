# Edge Short Links

Zero-dependency edge URL shortener for OpenRin serving `/go/:code` and `/s/:code` with click statistics, expiration control, and MCP tools.

- **Dual redirect prefixes**: Handles both `/go/:code` and `/s/:code` with `302` temporary or `301` permanent redirects.
- **Click tracking & safety**: Atomically increments click counts and timestamps with `no-store` caching, strictly allowing only `http://` and `https://` destinations.
- **Admin UI & automation**: Dedicated admin page with search, status filtering, pagination, and one-click copy, plus 3 MCP tools.

## Preview

![Edge Short Links admin console with 301/302 status codes, expiration dates, and click counts](/screenshots/plugin-shortlinks-admin.webp)

## Installation & Quick Usage

### Install

- **One-click in Admin**: Open the plugin marketplace in Admin and install `openRin/plugin-shortlinks`.
- **Via environment variable**: Add the following to your deployment config and redeploy:

```bash
RIN_PLUGINS="openRin/plugin-shortlinks#main"
```

### Quick Usage

1. Open **Short Links** (`/admin/shortlinks`) from the Admin sidebar.
2. Click **New Short Link** and enter a destination URL (leave the code blank to auto-generate a 6-character code).
3. Optionally pick `302` or `301`, set an expiration timestamp, or toggle active status.
4. Use the copy button on any row to share `/go/<code>`.

## Tips

- Redirect responses send `Cache-Control: no-store` and `X-Robots-Tag: noindex, nofollow` so edits and disables take effect immediately and redirect routes stay out of search indexes.
- Missing or disabled codes fall through to a standard `404` page; expired codes return `410 Gone`.
- **R2 Static Mirror support**: The manifest declares `workerRoutes: ["/go/", "/s/"]` so `/go/:code` and `/s/:code` route directly to the Worker after redeploying with a compatible build. Before redeploying, `/api/v1/shortlinks/go/:code` and `/api/v1/shortlinks/s/:code` work immediately as Worker-routed redirect endpoints.
- All data lives in the owned `shortlinks` table for clean uninstall purging.

<details>
<summary>Developer Reference (HTTP API, MCP Tools & D1 Schema)</summary>

### Public Redirect API (R2 Static Mirror Fallback)

Mounted at `/api/v1/shortlinks` (public, always sends `Cache-Control: no-store` and `X-Robots-Tag: noindex, nofollow`):

| Method & Path | Description |
| --- | --- |
| `GET /api/v1/shortlinks/go/:code` | Redirects to the destination URL (`302`/`301`) and increments clicks; returns `404` when missing/disabled and `410` when expired. |
| `GET /api/v1/shortlinks/s/:code` | Same behavior for the `/s/:code` prefix. |

### Admin HTTP API

Mounted at `/api/v1/admin/shortlinks` (requires `site:manage`):

| Method & Path | Description |
| --- | --- |
| `GET /api/v1/admin/shortlinks` | Paginated list supporting `limit`, `offset`, `q` (code/URL/title), and `enabled`. |
| `POST /api/v1/admin/shortlinks` | Create a short link (`409` on duplicate code, `400` on invalid URL/code). |
| `PUT /api/v1/admin/shortlinks/:id` | Update short link fields. |
| `DELETE /api/v1/admin/shortlinks/:id` | Delete a short link by ID. |

### MCP Tools

Automatically registered when the MCP plugin is active (requires `site:manage`):

| Tool | Mutating | Description |
| --- | --- | --- |
| `list_shortlinks` | No | Paginated short link lookup with search and enabled filter. |
| `create_shortlink` | Yes | Create a short link with optional custom code, status code, and expiry. |
| `delete_shortlink` | Yes | Delete a short link by ID. |

### D1 Schema (`shortlinks`)

```sql
CREATE TABLE IF NOT EXISTS shortlinks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  target_url TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  status_code INTEGER NOT NULL DEFAULT 302,
  enabled INTEGER NOT NULL DEFAULT 1,
  clicks INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT,
  last_clicked_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
```

Indexes: `idx_shortlinks_enabled (enabled)`, `idx_shortlinks_created_at (created_at DESC)`.

</details>
