# manymail-mcp · 以买邮 MCP Server 与 Skill

让 AI Agent 用自然语言完成整套邮件推广：**注册 → 加发件箱并测通 → 导联系人与分组 → 写邮件模版 → 草稿/群发 → 看进度与逐封日志 → 读回信并跟进 → 管 API Key / 改密 / 退出**。

- 面向 [Model Context Protocol](https://modelcontextprotocol.io) 的 stdio 服务端，把以买邮开放 API 的 **43 个 `/agent/*` 接口**全部暴露为 MCP 工具
- 同时附带一份 **Skill 手册**（`skills/manymail/SKILL.md`），给不支持 MCP 但支持 Skill / 提示词的 Agent 使用
- 零构建、零依赖服务：Node.js ≥ 18 即可运行
- Base URL：`https://api.hzhigzho.cn/api/v1`（可用 `MANYMAIL_BASE_URL` 覆盖）
- 官方文档：<https://www.hzhigzho.cn/docs/> · OpenAPI：<https://www.hzhigzho.cn/docs/openapi.json> · AI 摘要：<https://www.hzhigzho.cn/llms.txt>

## 工具一览（43）

| 分类 | 工具 |
| --- | --- |
| 账号与凭证（8） | `register` `login` `me` `list_keys` `create_key` `revoke_key` `change_password` `logout` |
| 发件箱（6） | `presets` `add_sender` `list_senders` `update_sender` `delete_sender` `test_sender` |
| 联系人（9） | `import_contacts` `add_contact` `batch_add_contacts` `list_contacts` `search_contacts` `get_contact` `update_contact` `delete_contact` `batch_delete_contacts` |
| 分组（3） | `list_categories` `create_category` `delete_category` |
| 邮件模版（6） | `list_templates` `create_template` `get_template` `update_template` `delete_template` `preview_template` |
| 发信与任务（7） | `send_email` `broadcast` `list_tasks` `get_task` `get_task_logs` `start_task` `stop_task` |
| 收件箱（4） | `list_messages` `get_message` `search_messages` `mark_message_read` |

> 每个工具与 REST 接口一一对应，详见文末对照表。

## 快速开始

### 1. 拿到凭证

三种方式任选其一：

1. 在工具里调用 `register` / `login`（账号密码）：服务端默认在响应里返回长期 **API Key**（`api_key`，`mmk_` 开头）与 token，MCP 会自动把 `api_key` 存进当前会话，43 个工具直接可用；把返回的 `api_key` 复制走给别的 AI 也能用；
2. 环境变量 `MANYMAIL_TOKEN`（或 `MANYMAIL_API_KEY`）传那枚 `mmk_` API Key —— 推荐给长期运行的 Agent，登录一次就能一直用，不受退出登录 / 改密影响；
3. 环境变量 `MANYMAIL_TOKEN` 传 JWT（`eyJ…` 开头）也支持。

### 2. 接入客户端

**Claude Desktop**（`claude_desktop_config.json`）：

```json
{
  "mcpServers": {
    "manymail": {
      "command": "npx",
      "args": ["-y", "github:highzo/manymail-mcp"],
      "env": {
        "MANYMAIL_TOKEN": "mmk_你的APIKey"
      }
    }
  }
}
```

**Cursor**（`.cursor/mcp.json`）：

```json
{
  "mcpServers": {
    "manymail": {
      "command": "npx",
      "args": ["-y", "github:highzo/manymail-mcp"],
      "env": { "MANYMAIL_TOKEN": "mmk_你的APIKey" }
    }
  }
}
```

**Codex CLI**（`~/.codex/config.toml`）：

```toml
[mcp_servers.manymail]
command = "npx"
args = ["-y", "github:highzo/manymail-mcp"]
env = { MANYMAIL_TOKEN = "mmk_你的APIKey" }
```

**本地克隆运行**：

```bash
git clone https://github.com/highzo/manymail-mcp.git
cd manymail-mcp
npm install
MANYMAIL_TOKEN=mmk_xxx npm start
```

### 3. 环境变量

| 变量 | 说明 |
| --- | --- |
| `MANYMAIL_TOKEN` | JWT 或 `mmk_` API Key；推荐 |
| `MANYMAIL_API_KEY` | 仅 API Key 时的别名 |
| `MANYMAIL_EMAIL` + `MANYMAIL_PASSWORD` | 启动后首次业务调用前自动登录（可选） |
| `MANYMAIL_BASE_URL` | 默认 `https://api.hzhigzho.cn/api/v1` |

## 让 AI 这样干活

```text
用户：帮我注册一个以买邮账号，用 my-qq@qq.com 和授权码 xxxx 加发件箱，
      把这三个客户导进去，写一封带姓名的报价模版先看预览，没问题就发给「客户A」分组。

Agent 调用顺序：
register → add_sender → test_sender → batch_add_contacts
        → create_template → preview_template
        → broadcast(categories:["客户A"], template_id, start:false)
        → get_task 核对 → start_task → get_task 轮询 → get_task_logs
```

关键约束（工具描述里也写了）：

- **会发真实邮件**。`broadcast` 默认 `start:true`，建议先 `start:false` 建草稿，确认后再 `start_task`。
- 联系人 `email` 已存在时 `add_contact` 会报错；改用 `update_contact`，或用 `batch_add_contacts` 自动去重更新。
- 模版用 Go `html/template` 语法：`{{.name}}` `{{.company}}` `{{.email}}` `{{.phone}}` `{{.position}}` `{{.industry}}`。
- 分页参数 `page_size` 最大 200（任务列表 `limit` 最大 100）。
- 响应统一 `{code,message,data}`，`code=0` 成功；`message` 为中文提示。

## Skill 安装

把 `skills/manymail/` 整个目录复制到你的技能目录即可（例如 WorkBuddy / Claude 的 `~/.workbuddy/skills/manymail/`）：

```bash
cp -r skills/manymail ~/.workbuddy/skills/manymail
```

`SKILL.md` 内含 frontmatter（`name` / `description`）、完整工作流、每个工具的入参说明与常见错误处理，不依赖 MCP 也能指引 Agent 直接调用 HTTP 接口。

## 本地自测

```bash
npm run smoke
```

会启动 MCP server、列出 43 个工具，并调用公开接口 `presets` 验证连通性。

## REST 对照表

| MCP 工具 | REST 接口 |
| --- | --- |
| `register` | `POST /agent/register` |
| `login` | `POST /agent/login` |
| `me` | `GET /agent/me` |
| `list_keys` / `create_key` / `revoke_key` | `GET /agent/keys` / `POST /agent/keys` / `DELETE /agent/keys/{id}` |
| `change_password` / `logout` | `POST /agent/password` / `POST /agent/logout` |
| `presets` | `GET /agent/presets?email=` |
| `add_sender` / `list_senders` / `update_sender` / `delete_sender` / `test_sender` | `POST /agent/senders` / `GET /agent/senders` / `PUT /agent/senders/{id}` / `DELETE /agent/senders/{id}` / `POST /agent/senders/{id}/test` |
| `import_contacts` | `POST /agent/contacts` |
| `add_contact` / `batch_add_contacts` / `batch_delete_contacts` | `POST /agent/contacts/single` / `POST /agent/contacts/batch` / `POST /agent/contacts/delete` |
| `list_contacts` / `search_contacts` / `get_contact` / `update_contact` / `delete_contact` | `GET /agent/contacts` / `GET /agent/contacts/search` / `GET /agent/contacts/detail/{id}` / `PUT /agent/contacts/{id}` / `DELETE /agent/contacts/{id}` |
| `list_categories` / `create_category` / `delete_category` | `GET /agent/categories` / `POST /agent/categories` / `DELETE /agent/categories/{id}` |
| `list_templates` / `create_template` / `get_template` / `update_template` / `delete_template` / `preview_template` | `GET/POST /agent/templates`、`GET/PUT/DELETE /agent/templates/{id}`、`POST /agent/templates/{id}/preview` |
| `send_email` / `broadcast` | `POST /agent/send` / `POST /agent/broadcast` |
| `list_tasks` / `get_task` / `get_task_logs` / `start_task` / `stop_task` | `GET /agent/tasks`、`GET /agent/tasks/{id}`、`GET /agent/tasks/{id}/logs`、`POST /agent/tasks/{id}/start`、`POST /agent/tasks/{id}/stop` |
| `list_messages` / `get_message` / `search_messages` / `mark_message_read` | `GET /agent/messages`、`GET /agent/messages/detail/{id}`、`GET /agent/messages/search`、`POST /agent/messages/{id}/read` |

## License

MIT © 浙江嗨佐科技有限公司 (HIGHZO)
