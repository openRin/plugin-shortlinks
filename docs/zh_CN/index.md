# 边缘短链

为 OpenRin 提供零额外依赖的 `/go/:code` 与 `/s/:code` 边缘短链跳转插件，内置点击统计、过期控制与 MCP 工具。

- **双前缀跳转**：同时响应 `/go/:code` 与 `/s/:code`，支持 `302` 临时与 `301` 永久重定向。
- **点击统计与安全**：原子计数点击次数与最近点击时间，响应默认 `no-store` 确保数据准确，并严格限制目标地址仅允许 `http://` 与 `https://`。
- **管理后台与自动化**：提供支持搜索、状态筛选、分页与一键复制的独立管理页，同时暴露 3 个 MCP 工具。

## 界面预览

![边缘短链管理后台列表，支持 301/302 状态码、过期时间与点击统计](/screenshots/plugin-shortlinks-admin.webp)

## 安装与快速使用

### 安装

- **后台一键安装**：前往管理后台插件市场，搜索并安装 `openRin/plugin-shortlinks`。
- **环境变量安装**：在部署配置中加入以下变量并重新部署：

```bash
RIN_PLUGINS="openRin/plugin-shortlinks#main"
```

### 快速使用

1. 进入管理后台左侧菜单的 **边缘短链**（`/admin/shortlinks`）。
2. 点击右上角 **新建短链**，填写目标链接（支持留空短码自动生成 6 位随机短码）。
3. 按需选择跳转类型（`302` / `301`）、设置过期时间或启停状态。
4. 在列表中点击复制按钮即可获取 `/go/<短码>` 完整链接并对外分享。

## 使用提示

- 跳转响应自带 `Cache-Control: no-store` 与 `X-Robots-Tag: noindex, nofollow`，修改目标链接或停用后立即生效，且不会被搜索引擎收录跳转页。
- 已停用或不存在的短码返回标准 `404` 页面；已过期的短码返回 `410 Gone`。
- 支持 **R2 静态镜像** 模式：清单已声明 `workerRoutes: ["/go/", "/s/"]`，站点使用新版构建重新部署后 `/go/:code` 与 `/s/:code` 会直达 Worker；在重新部署前，也可立即通过 `/api/v1/shortlinks/go/:code` 或 `/api/v1/shortlinks/s/:code` 完成跳转并统计点击。
- 插件声明了独立数据表 `shortlinks`，卸载并清理数据时可安全回收。

<details>
<summary>开发者参考（API、MCP 工具与 D1 表结构）</summary>

### 公开跳转接口（R2 静态镜像回退）

挂载于 `/api/v1/shortlinks`（无需登录，响应固定 `Cache-Control: no-store` 与 `X-Robots-Tag: noindex, nofollow`）：

| 方法与路径 | 说明 |
| --- | --- |
| `GET /api/v1/shortlinks/go/:code` | 校验并跳转到目标链接（`302` / `301`），原子累加点击次数；不存在/停用返回 `404`，过期返回 `410`。 |
| `GET /api/v1/shortlinks/s/:code` | 同上，对应 `/s/:code` 前缀。 |

### HTTP 管理接口

所有接口挂载于 `/api/v1/admin/shortlinks`，要求 `site:manage` 权限：

| 方法与路径 | 说明 |
| --- | --- |
| `GET /api/v1/admin/shortlinks` | 分页列表，支持 `limit`、`offset`、`q`（匹配短码/目标链接/标题）、`enabled`。 |
| `POST /api/v1/admin/shortlinks` | 创建短链；重复短码返回 `409`，非法协议或短码返回 `400`。 |
| `PUT /api/v1/admin/shortlinks/:id` | 更新短链字段。 |
| `DELETE /api/v1/admin/shortlinks/:id` | 删除指定短链。 |

### MCP 工具

当站点启用 MCP 插件时自动注册以下工具（要求 `site:manage` 权限）：

| 工具名 | 变更 | 说明 |
| --- | --- | --- |
| `list_shortlinks` | 否 | 分页查询短链列表，支持关键词与启用状态筛选。 |
| `create_shortlink` | 是 | 创建短链，支持自定义短码、跳转码与过期时间。 |
| `delete_shortlink` | 是 | 按 ID 删除短链。 |

### D1 表结构（`shortlinks`）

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

索引：`idx_shortlinks_enabled (enabled)`、`idx_shortlinks_created_at (created_at DESC)`。

</details>
