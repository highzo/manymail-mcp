---
name: manymail
description: 以买邮（ManyMail）邮件营销平台操作手册。当用户要用 AI 或程序注册账号、添加发件箱（邮箱+授权码）、单个或批量管理联系人、自动分组、创建带变量的邮件模版、群发或单发邮件、查看任务进度与逐封发送日志、读取并搜索收件箱回信、管理 API Key、修改密码或退出登录时使用。覆盖 43 个 /agent 接口，也可配合 manymail-mcp 使用。
---

# 以买邮 ManyMail 操作手册

以买邮把所有邮件推广能力开放为 HTTP 接口：**注册 → 加发件箱并测通 → 导联系人与分组 → 写邮件模版 → 草稿/群发 → 看进度与日志 → 读回信跟进 → 管凭证**。
用户只需要提供两样东西：**发件邮箱地址** + **邮箱授权码（应用专用密码）**，其余全部可以由你完成。

- Base URL：`https://api.hzhigzho.cn/api/v1`（备用 `https://www.hzhigzho.cn/api/v1`）
- 机器可读定义：`https://www.hzhigzho.cn/docs/openapi.json`
- 站点摘要：`https://www.hzhigzho.cn/llms.txt`
- 人类文档：`https://www.hzhigzho.cn/docs/`

## 认证

- **最省事：登录 / 注册即得长期 Key。** `POST /agent/login`（或 `/agent/register`）默认在 `data` 里同时返回 `token` 与 `api_key`（`mmk_` 开头，明文只返回这一次）；把 `api_key` 记下来，之后 **全部 40 个需登录接口**（发件箱、联系人、分组、模版、群发/单发、任务与日志、收件箱、Key 管理、改密/退出）带 `X-API-Key: mmk_xxx` 或 `Authorization: Bearer mmk_xxx` 即可，不需要再登录，也不受退出登录 / 改密影响。传 `issue_key:false` 可只取 token。
- 也可以继续用注册 / 登录返回的 JWT：`Authorization: Bearer <token>`。
- 想区分用途（例如 `cursor-agent`、`n8n-workflow`）时，用 `POST /agent/keys {"name":"…"}` 另签发一枚；同账号最多保留 30 枚有效 Key，登录签发时超出会返回 `api_key_error`（登录本身仍成功）。
- GET 接口也可用 `?token=xxx`。
- 响应统一为 `{"code":0,"message":"success","data":{…}}`；`code != 0` 即失败（401 未登录 / 400 参数错 / 404 不存在 / 403 封禁）。

## 标准工作流（照着做）

1. `POST /agent/register`（或 `/agent/login`）拿 `token` 与长期 `api_key`（`mmk_` 开头，默认 `issue_key:true` 签发）；之后所有请求带 `X-API-Key: <api_key>` 即可。没有账号时用户名可用英文数字下划线。
2. `POST /agent/senders` 添加发件箱：`{"email":"you@qq.com","auth_code":"授权码"}`，服务器地址自动识别，不用填 SMTP。
3. `POST /agent/senders/{id}/test` 测通 SMTP 再继续；失败就检查授权码或换 `smtp_host`。
4. `POST /agent/contacts/batch` 批量加联系人（可带姓名/公司/电话/分组）；不指定分组时每 800 人自动切成「分组1」「分组2」。单个加用 `/agent/contacts/single`。
5. （可选）`POST /agent/templates` 建模版，正文用 Go `html/template` 变量 `{{.name}}` `{{.company}}` `{{.email}}` `{{.phone}}` `{{.position}}` `{{.industry}}`；`subject_pool` 可放多个主题轮换。再 `POST /agent/templates/{id}/preview` 用 `{"data":{"name":"张三"}}` 渲染核对。
6. `POST /agent/broadcast` 群发。**真实邮件场景建议先 `"start": false` 建草稿**，`GET /agent/tasks/{id}` 核对收件人数与内容，再 `POST /agent/tasks/{id}/start` 启动；可传 `categories`（分组名）或 `template_id` / `template_ids`。
7. `GET /agent/tasks/{id}` 轮询 `progress` 与 `stats`；`GET /agent/tasks/{id}/logs` 看逐封日志，把 `failed` 的挑出来用 `/agent/send` 或新任务重发。
8. `GET /agent/messages?unread=1` 看未读回信 → `GET /agent/messages/detail/{id}` 读全文 → `POST /agent/messages/{id}/read` 标已读；`GET /agent/messages/search?q=&email=` 按关键词或联系人搜索。
9. 登录时已默认签发长期 API Key；如需额外一枚（分用途 / 换了运行环境）用 `POST /agent/keys {"name":"my-agent"}`，后续只用 `X-API-Key`。`GET /agent/me` 返回 `auth_method`（`jwt` / `api_key`）与 `api_key_count` 可自查。
10. 结束或安全要求时 `POST /agent/logout` 吊销 JWT；`DELETE /agent/keys/{id}` 吊销 Key；`POST /agent/password` 改密（返回新 token，旧 JWT 全失效）。

## 工具 / 接口参考

### 账号与凭证

| 接口 | 说明 | 关键参数 |
| --- | --- | --- |
| `POST /agent/register` | 注册并返回 token 与长期 `api_key`（公开） | `username`, `password`(≥6), `issue_key?`(默认 true), `key_name?` |
| `POST /agent/login` | 登录并默认签发长期 `api_key`（公开） | `username`, `password`, `issue_key?`(默认 true), `key_name?`, `device_id?` |
| `GET /agent/me` | 账号自检，返回配额、联系人总数、分组、最近任务、`next_steps` | — |
| `GET /agent/keys` | 已签发 Key（只显示前缀） | — |
| `POST /agent/keys` | 另签发一枚长期 API Key，明文只返回一次（登录时已默认签发） | `name?` |
| `DELETE /agent/keys/{id}` | 吊销 API Key | — |
| `POST /agent/password` | 改密，旧 JWT 全失效，返回新 token | `old_password`, `new_password` |
| `POST /agent/logout` | 退出，服务端 `token_version`+1；API Key 不受影响 | — |

### 发件箱

| 接口 | 说明 | 关键参数 |
| --- | --- | --- |
| `GET /agent/presets?email=` | 公开查该邮箱 SMTP/IMAP 参数与服务商提示 | `email` |
| `POST /agent/senders` | 添加发件箱，地址自动识别 | `email`, `auth_code`（或 `password`）, `from_name?`, `daily_limit?`, `smtp_host?`, `smtp_port?`, `imap_enabled?` |
| `GET /agent/senders` | 列表（不含密码） | — |
| `PUT /agent/senders/{id}` | 改发件箱，只传要改的字段，立即刷新发件池 | `from_name`, `auth_code`, `smtp_host`, `daily_limit`, `status`, `group`, `tags` 等 |
| `DELETE /agent/senders/{id}` | 删除并从发件池移除 | — |
| `POST /agent/senders/{id}/test` | 测试 SMTP 连接 | — |

### 联系人

| 接口 | 说明 | 关键参数 |
| --- | --- | --- |
| `POST /agent/contacts` | 批量导入，自动分组 | `emails?`, `text?`, `category?`, `group_size?`（默认 800，-1 不拆，≤5000） |
| `POST /agent/contacts/single` | 单个增加；邮箱已存在报 400 并提示用 PUT | `email`, `name?`, `company?`, `phone?`, `position?`, `address?`, `remark?`, `industry?`, `status?`, `category?` / `category_id?`, `tags?` |
| `POST /agent/contacts/batch` | 批量增加，可带资料；元素可带各自分组 | `contacts`（邮箱字符串或对象数组）, `category?`, `group_size?` |
| `GET /agent/contacts` | 分页列表与组合筛选 | `q?`, `email?`, `category?`, `category_id?`, `status?`, `page?`, `page_size?`(≤200) |
| `GET /agent/contacts/search` | 精简搜索 | `q`, `limit?`(≤200) |
| `GET /agent/contacts/detail/{id}` | 详情 | — |
| `PUT /agent/contacts/{id}` | 改资料 / 换分组 | 同 single |
| `DELETE /agent/contacts/{id}` | 删除单个 | — |
| `POST /agent/contacts/delete` | 批量删除 | `ids?`, `emails?` |

### 分组

| 接口 | 说明 | 关键参数 |
| --- | --- | --- |
| `GET /agent/categories` | 分组列表，带每组人数 | — |
| `POST /agent/categories` | 新建空分组 | `name` |
| `DELETE /agent/categories/{id}` | 删除分组 | `delete_contacts=true` 时连同联系人删除 |

### 邮件模版

| 接口 | 说明 | 关键参数 |
| --- | --- | --- |
| `GET /agent/templates` | 列表 | `keyword?`, `status?` |
| `POST /agent/templates` | 新建 | `name`, `subject?` / `subject_pool?`, `html_content?`, `text_content?`, `content?`, `description?`, `category?`, `status?`, `variables?` |
| `GET /agent/templates/{id}` | 详情 | — |
| `PUT /agent/templates/{id}` | 修改 | 同上 |
| `DELETE /agent/templates/{id}` | 删除 | — |
| `POST /agent/templates/{id}/preview` | 渲染预览，返回 subject/html/text | `data?`（变量值） |

### 发信与任务

| 接口 | 说明 | 关键参数 |
| --- | --- | --- |
| `POST /agent/send` | 单发 | `to`, `subject?`, `content?` 或 `template_id?`, `html?`, `signature?`, `from?` |
| `POST /agent/broadcast` | 群发/建草稿 | `subject?`+`content?` 或 `template_id?`/`template_ids?`, `categories?`, `category_ids?`, `emails?`, `start?`(默认 true), `batch_size?`(≤100), `send_interval?`, `html?`, `name?` |
| `GET /agent/tasks` | 任务列表（我发布的） | `status?`, `limit?`(≤100) |
| `GET /agent/tasks/{id}` | 任务进度与统计 | — |
| `GET /agent/tasks/{id}/logs` | 逐封发送日志（含失败原因） | `page?`, `page_size?` |
| `POST /agent/tasks/{id}/start` | 启动草稿 | — |
| `POST /agent/tasks/{id}/stop` | 停止发送中任务（已发不撤回） | — |

### 收件箱

| 接口 | 说明 | 关键参数 |
| --- | --- | --- |
| `GET /agent/messages` | 收件列表（带 200 字摘要） | `q?`, `from?`, `account?`, `unread=1`, `junk=0`, `page?`, `page_size?`(≤200) |
| `GET /agent/messages/detail/{id}` | 全文（text 2 万字 / html 3 万字）+ 附件信息 | — |
| `GET /agent/messages/search` | 搜索回信，400 字摘要 | `q?`, `email?`, `limit?`(≤100) |
| `POST /agent/messages/{id}/read` | 标记已读 | — |

## 示例

```bash
API=https://api.hzhigzho.cn/api/v1

# 1) 注册
curl -s -X POST $API/agent/register -H 'Content-Type: application/json' \
  -d '{"username":"my-ai-agent","password":"a-strong-password"}'
# → data.token

# 2) 加发件箱并测通
curl -s -X POST $API/agent/senders -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"email":"you@qq.com","auth_code":"邮箱授权码","from_name":"张三"}'
curl -s -X POST $API/agent/senders/<sender_id>/test -H "Authorization: Bearer $TOKEN"

# 3) 批量加联系人（带资料、自动分组）
curl -s -X POST $API/agent/contacts/batch -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"contacts":[{"email":"a@example.com","name":"李四","company":"ACME","category":"客户A"},
                   "b@example.com"],"group_size":800}'

# 4) 建模版并预览
curl -s -X POST $API/agent/templates -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"name":"报价跟进","subject_pool":["{{.name}}，A-1200 报价单","{{.company}} 采购报价"],
       "html_content":"<p>{{.name}} 您好，附件是给 {{.company}} 的报价。</p>"}'
curl -s -X POST $API/agent/templates/<tid>/preview -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -d '{"data":{"name":"李四","company":"ACME"}}'

# 5) 先建草稿再启动
curl -s -X POST $API/agent/broadcast -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"template_id":"<tid>","categories":["客户A"],"start":false}'
curl -s -X POST $API/agent/tasks/<cid>/start -H "Authorization: Bearer $TOKEN"

# 6) 看进度与失败日志
curl -s $API/agent/tasks/<cid> -H "Authorization: Bearer $TOKEN"
curl -s "$API/agent/tasks/<cid>/logs?page=1&page_size=50" -H "Authorization: Bearer $TOKEN"

# 7) 读未读回信
curl -s "$API/agent/messages?unread=1" -H "Authorization: Bearer $TOKEN"
curl -s $API/agent/messages/detail/<mid> -H "Authorization: Bearer $TOKEN"
```

## 注意事项

- **群发会真实发信**：不确定收件人或内容时先用 `start:false` 建草稿，确认后再启动。
- 授权码不是登录密码：QQ/163/Gmail 等需要在网页版开启 SMTP 并生成授权码/应用专用密码。
- 发件箱数量按账号配额（默认 1 个），需要更多联系 `mark@highzo.com`。
- 发送配额：每个发件箱可设 `daily_limit`，多账号自动轮询分摊。
- 模版变量缺失时渲染为空字符串，预览时请传全 `data`。
- 修改分组或删除分组前先用 `GET /agent/contacts?category=...` 确认人数；`DELETE /agent/categories/{id}?delete_contacts=true` 会删联系人。
- `message` 为中文提示，控制流请以 `code` 和 HTTP 状态判断。
- 会话安全：不要泄露 token / API Key；在日志里用 `mmk_` 前缀识别。

## 配合 MCP 使用

如果客户端支持 MCP，直接安装 `manymail-mcp`（`npx -y github:highzo/manymail-mcp`，环境变量 `MANYMAIL_TOKEN`），上述 43 个接口即为 43 个同名工具，参数与本手册一致。
