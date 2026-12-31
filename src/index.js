#!/usr/bin/env node
/**
 * ManyMail (以买邮) MCP Server
 * 通过 stdio 传输把 43 个 /agent 接口暴露为 MCP tools，供 Claude Desktop / Cursor / Codex / WorkBuddy 等客户端调用。
 *
 * 环境变量：
 *   MANYMAIL_TOKEN      JWT 或 mmk_ API Key（可选；也可在对话里调用 login 工具）
 *   MANYMAIL_API_KEY    仅 API Key 时使用（等价于 MANYMAIL_TOKEN）
 *   MANYMAIL_EMAIL      配合 MANYMAIL_PASSWORD 自动登录（可选）
 *   MANYMAIL_PASSWORD   配合 MANYMAIL_EMAIL 自动登录（可选）
 *   MANYMAIL_BASE_URL   默认 https://api.hzhigzho.cn/api/v1
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const BASE_URL = (process.env.MANYMAIL_BASE_URL || "https://api.hzhigzho.cn/api/v1").replace(/\/+$/, "");

const session = {
  token: process.env.MANYMAIL_TOKEN || process.env.MANYMAIL_API_KEY || "",
  username: process.env.MANYMAIL_EMAIL || "",
  password: process.env.MANYMAIL_PASSWORD || "",
};

function authHeaders() {
  const h = { "Content-Type": "application/json", Accept: "application/json" };
  if (session.token) {
    if (session.token.startsWith("mmk_")) h["X-API-Key"] = session.token;
    h["Authorization"] = "Bearer " + session.token;
  }
  return h;
}

async function callApi(method, path, { query, body } = {}) {
  const url = new URL(BASE_URL + path);
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
    }
  }
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: authHeaders(),
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (err) {
    throw new Error(`请求失败（网络错误）: ${method} ${path} — ${err.message}`);
  }
  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`响应不是合法 JSON（HTTP ${res.status}）: ${text.slice(0, 300)}`);
  }
  if (!res.ok || (typeof json.code === "number" && json.code !== 0)) {
    const msg = json.message || json.error || res.statusText || "unknown error";
    const err = new Error(`API 错误（HTTP ${res.status}，code=${json.code ?? "?"}）: ${msg}`);
    err.payload = json;
    throw err;
  }
  return json.data !== undefined ? json.data : json;
}

function ok(data) {
  return { content: [{ type: "text", text: typeof data === "string" ? data : JSON.stringify(data, null, 2) }] };
}

function fail(err) {
  const extra = err && err.payload ? { detail: err.payload } : {};
  return {
    isError: true,
    content: [{ type: "text", text: JSON.stringify({ error: err.message || String(err), ...extra }, null, 2) }],
  };
}

function run(fn) {
  return async (args) => {
    try {
      if (!session.token && !["register", "login", "presets"].includes(currentTool)) {
        // 有账号密码时先自动登录一次
        if (session.username && session.password) {
          const data = await callApi("POST", "/agent/login", {
            body: { username: session.username, password: session.password },
          });
          if (data) session.token = data.api_key || data.token || session.token;
        }
      }
      return ok(await fn(args || {}));
    } catch (err) {
      return fail(err);
    }
  };
}

let currentTool = "";
function tool(server, name, config, handler) {
  server.registerTool(
    name,
    config,
    async (args) => {
      currentTool = name;
      return handler(args);
    }
  );
}

const server = new McpServer({
  name: "manymail",
  version: "1.0.0",
});

// ---------------------------------------------------------------------------
// 账号与凭证
// ---------------------------------------------------------------------------
tool(
  server,
  "register",
  {
    title: "注册以买邮账号（顺带拿长期 API Key）",
    description:
      "公开接口。用 username + password 注册，响应里同时返回 token 和长期 API Key（api_key，mmk_ 开头）。" +
      "本 MCP 会自动把 api_key 存入当前会话，后续 43 个工具直接可用；这个 api_key 也可以交给别的 AI 或系统长期使用（明文只返回这一次）。",
    inputSchema: {
      username: z.string().describe("邮箱 / 手机号 / 英文数字下划线"),
      password: z.string().min(6).describe("密码，至少 6 位"),
      key_name: z.string().optional().describe("给这枚 Key 起个用途备注，默认 ai-agent"),
    },
  },
  run(async (a) => {
    const data = await callApi("POST", "/agent/register", {
      body: { username: a.username, password: a.password, issue_key: true, key_name: a.key_name },
    });
    if (data) session.token = data.api_key || data.token || session.token;
    return data;
  })
);

tool(
  server,
  "login",
  {
    title: "登录以买邮账号（默认返回长期 API Key）",
    description:
      "用账号密码登录，响应默认返回长期 API Key（api_key，mmk_ 开头，明文只返回这一次），本 MCP 会把它存入当前会话并用于后续所有工具调用。" +
      "也可以把这枚 api_key 复制给别的 AI / 自动化系统，作为 MANYMAIL_API_KEY 环境变量长期使用（全部 40 个需登录接口都认这个 Key）。",
    inputSchema: {
      username: z.string(),
      password: z.string(),
      key_name: z.string().optional().describe("给这枚 Key 起个用途备注，默认 ai-agent"),
    },
  },
  run(async (a) => {
    const data = await callApi("POST", "/agent/login", {
      body: { username: a.username, password: a.password, issue_key: true, key_name: a.key_name },
    });
    if (data) session.token = data.api_key || data.token || session.token;
    return data;
  })
);

tool(
  server,
  "me",
  {
    title: "账号自检",
    description: "返回发件箱数、账号配额、联系人总数、分组列表、最近任务以及 next_steps（下一步该做什么）。开始任何任务前先调用。",
    inputSchema: {},
  },
  run(async () => callApi("GET", "/agent/me"))
);

tool(
  server,
  "list_keys",
  {
    title: "查看 API Key 列表",
    description: "列出已签发的长期 API Key（只显示前缀）。",
    inputSchema: {},
  },
  run(async () => callApi("GET", "/agent/keys"))
);

tool(
  server,
  "create_key",
  {
    title: "签发长期 API Key",
    description: "签发 mmk_ 开头的长期 API Key，明文只返回一次，请妥善保存。",
    inputSchema: { name: z.string().optional().describe("备注名，默认 ai-agent") },
  },
  run(async (a) => callApi("POST", "/agent/keys", { body: { name: a.name } }))
);

tool(
  server,
  "revoke_key",
  {
    title: "吊销 API Key",
    description: "按 id 吊销一个长期 API Key。",
    inputSchema: { id: z.string().describe("API Key 记录 id") },
  },
  run(async (a) => callApi("DELETE", `/agent/keys/${encodeURIComponent(a.id)}`))
);

tool(
  server,
  "change_password",
  {
    title: "修改密码",
    description: "传原密码与新密码。成功后旧 JWT 全部失效，返回新 token 并自动更新当前会话；API Key 不受影响。",
    inputSchema: {
      old_password: z.string(),
      new_password: z.string().min(6),
    },
  },
  run(async (a) => {
    const data = await callApi("POST", "/agent/password", { body: { old_password: a.old_password, new_password: a.new_password } });
    if (data && data.token) session.token = data.token;
    return data;
  })
);

tool(
  server,
  "logout",
  {
    title: "退出登录",
    description: "服务端吊销该账号已签发的全部 JWT（token_version +1）。API Key 不受影响，需 revoke_key 单独吊销。",
    inputSchema: {},
  },
  run(async () => {
    const data = await callApi("POST", "/agent/logout", { body: {} });
    if (session.token && !session.token.startsWith("mmk_")) session.token = "";
    return data;
  })
);

// ---------------------------------------------------------------------------
// 发件箱
// ---------------------------------------------------------------------------
tool(
  server,
  "presets",
  {
    title: "查询邮箱 SMTP/IMAP 参数",
    description: "公开接口，无需登录。传入邮箱地址返回应使用的 SMTP/IMAP 服务器、端口与服务商提示（例如 QQ 邮箱需授权码）。",
    inputSchema: { email: z.string().describe("例如 you@qq.com") },
  },
  run(async (a) => callApi("GET", "/agent/presets", { query: { email: a.email } }))
);

tool(
  server,
  "add_sender",
  {
    title: "添加发件箱",
    description: "只需邮箱地址与授权码（或应用专用密码），SMTP/IMAP 服务器自动识别。内置 QQ/163/126/Gmail/Outlook/iCloud/阿里/腾讯企业邮，自有域名查 MX。添加后建议调用 test_sender 测通。",
    inputSchema: {
      email: z.string().describe("发件邮箱地址"),
      auth_code: z.string().optional().describe("邮箱授权码 / 应用专用密码（也可用 password 字段）"),
      password: z.string().optional().describe("auth_code 的别名"),
      from_name: z.string().optional().describe("发件人显示名"),
      daily_limit: z.number().int().optional().describe("每日发信上限，0 表示默认"),
      smtp_host: z.string().optional(),
      smtp_port: z.number().int().optional(),
      imap_host: z.string().optional(),
      imap_port: z.number().int().optional(),
      imap_enabled: z.boolean().optional().describe("是否开启收信同步，默认 true"),
    },
  },
  run(async (a) =>
    callApi("POST", "/agent/senders", {
      body: { auth_code: a.auth_code ?? a.password, ...a },
    })
  )
);

tool(
  server,
  "list_senders",
  {
    title: "发件箱列表",
    description: "列出当前账号的发件箱（不含密码）。",
    inputSchema: {},
  },
  run(async () => callApi("GET", "/agent/senders"))
);

tool(
  server,
  "update_sender",
  {
    title: "修改发件箱",
    description: "按 id 修改发件箱，只传要改的字段。改完立即刷新发件池。",
    inputSchema: {
      id: z.string(),
      from_name: z.string().optional(),
      from_email: z.string().optional(),
      auth_code: z.string().optional(),
      password: z.string().optional(),
      smtp_host: z.string().optional(),
      smtp_port: z.number().int().optional(),
      imap_host: z.string().optional(),
      imap_port: z.number().int().optional(),
      imap_enabled: z.boolean().optional(),
      daily_limit: z.number().int().optional(),
      status: z.string().optional(),
      group: z.string().optional(),
      tags: z.array(z.string()).optional(),
    },
  },
  run(async ({ id, ...rest }) => callApi("PUT", `/agent/senders/${encodeURIComponent(id)}`, { body: rest }))
);

tool(
  server,
  "delete_sender",
  {
    title: "删除发件箱",
    description: "按 id 删除发件箱并从多账号发件池移除。",
    inputSchema: { id: z.string() },
  },
  run(async (a) => callApi("DELETE", `/agent/senders/${encodeURIComponent(a.id)}`))
);

tool(
  server,
  "test_sender",
  {
    title: "测试发件箱 SMTP 连接",
    description: "按 id 测试 SMTP 连接是否可用。发信前先测通，避免群发全部失败。",
    inputSchema: { id: z.string() },
  },
  run(async (a) => callApi("POST", `/agent/senders/${encodeURIComponent(a.id)}/test`, { body: {} }))
);

// ---------------------------------------------------------------------------
// 联系人
// ---------------------------------------------------------------------------
const contactFields = {
  name: z.string().optional(),
  company: z.string().optional(),
  phone: z.string().optional(),
  position: z.string().optional(),
  address: z.string().optional(),
  remark: z.string().optional(),
  industry: z.string().optional(),
  status: z.string().optional(),
  category: z.string().optional().describe("分组名"),
  category_id: z.string().optional().describe("分组 id"),
  tags: z.array(z.string()).optional(),
};

tool(
  server,
  "import_contacts",
  {
    title: "批量导入联系人（自动分组）",
    description: "传 emails 数组或整块 text；每 group_size（默认 800）人自动切分为「分组1」「分组2」；重复邮箱不重复建。",
    inputSchema: {
      emails: z.array(z.string()).optional(),
      text: z.string().optional().describe("整块文本，支持换行/逗号/分号/空格/制表符分隔"),
      category: z.string().optional().describe("分组名前缀；为空则用 分组1、分组2"),
      group_size: z.number().int().optional().describe("每组人数，默认 800，-1 不拆分，上限 5000"),
    },
  },
  run(async (a) => callApi("POST", "/agent/contacts", { body: a }))
);

tool(
  server,
  "add_contact",
  {
    title: "单个增加联系人",
    description: "新增一个联系人，可带姓名/公司/电话/职位/地址/备注/行业/标签/分组。email 已存在会报错并提示用 update_contact。",
    inputSchema: { email: z.string(), ...contactFields },
  },
  run(async (a) => callApi("POST", "/agent/contacts/single", { body: a }))
);

tool(
  server,
  "batch_add_contacts",
  {
    title: "批量增加联系人（可带资料）",
    description: "contacts 元素可以是邮箱字符串或联系人对象（可各自带 category）。元素自带分组时逐条归类，否则整批按 group_size（默认 800）自动分组。",
    inputSchema: {
      contacts: z
        .array(z.union([z.string(), z.object({ email: z.string(), ...contactFields })]))
        .describe("邮箱字符串或联系人对象数组"),
      category: z.string().optional().describe("整批默认分组名"),
      group_size: z.number().int().optional(),
    },
  },
  run(async (a) => callApi("POST", "/agent/contacts/batch", { body: a }))
);

tool(
  server,
  "list_contacts",
  {
    title: "联系人分页列表",
    description: "按关键词、邮箱、分组名/分组 id、状态筛选，分页返回 {total,page,page_size,items}。",
    inputSchema: {
      q: z.string().optional().describe("模糊匹配邮箱/姓名/公司/电话"),
      email: z.string().optional().describe("精确匹配邮箱"),
      category: z.string().optional().describe("分组名"),
      category_id: z.string().optional(),
      status: z.string().optional(),
      page: z.number().int().optional(),
      page_size: z.number().int().optional().describe("默认 20，最大 200"),
    },
  },
  run(async (a) => callApi("GET", "/agent/contacts", { query: a }))
);

tool(
  server,
  "search_contacts",
  {
    title: "搜索联系人",
    description: "按邮箱/姓名/公司/电话模糊匹配，返回精简字段。",
    inputSchema: {
      q: z.string().describe("关键词"),
      limit: z.number().int().optional().describe("默认 20，最大 200"),
    },
  },
  run(async (a) => callApi("GET", "/agent/contacts/search", { query: a }))
);

tool(
  server,
  "get_contact",
  {
    title: "联系人详情",
    description: "按 id 获取单个联系人完整资料。",
    inputSchema: { id: z.string() },
  },
  run(async (a) => callApi("GET", `/agent/contacts/detail/${encodeURIComponent(a.id)}`))
);

tool(
  server,
  "update_contact",
  {
    title: "修改联系人 / 换分组",
    description: "按 id 修改联系人，只传要改的字段；传 category 或 category_id 即移动到对应分组。",
    inputSchema: { id: z.string(), email: z.string().optional(), ...contactFields },
  },
  run(async ({ id, ...rest }) => callApi("PUT", `/agent/contacts/${encodeURIComponent(id)}`, { body: rest }))
);

tool(
  server,
  "delete_contact",
  {
    title: "删除单个联系人",
    description: "按 id 删除联系人。",
    inputSchema: { id: z.string() },
  },
  run(async (a) => callApi("DELETE", `/agent/contacts/${encodeURIComponent(a.id)}`))
);

tool(
  server,
  "batch_delete_contacts",
  {
    title: "批量删除联系人",
    description: "按 ids 或 emails 批量删除联系人，两者可同时传。",
    inputSchema: {
      ids: z.array(z.string()).optional(),
      emails: z.array(z.string()).optional(),
    },
  },
  run(async (a) => callApi("POST", "/agent/contacts/delete", { body: a }))
);

// ---------------------------------------------------------------------------
// 分组
// ---------------------------------------------------------------------------
tool(
  server,
  "list_categories",
  {
    title: "分组列表",
    description: "列出全部分组，带每组联系人数。",
    inputSchema: {},
  },
  run(async () => callApi("GET", "/agent/categories"))
);

tool(
  server,
  "create_category",
  {
    title: "新建分组",
    description: "新建一个空分组，返回分组 id。",
    inputSchema: { name: z.string() },
  },
  run(async (a) => callApi("POST", "/agent/categories", { body: a }))
);

tool(
  server,
  "delete_category",
  {
    title: "删除分组",
    description: "按 id 删除分组。默认保留联系人；delete_contacts=true 时连同组内联系人一并删除。",
    inputSchema: {
      id: z.string(),
      delete_contacts: z.boolean().optional(),
    },
  },
  run(async (a) =>
    callApi("DELETE", `/agent/categories/${encodeURIComponent(a.id)}`, {
      query: { delete_contacts: a.delete_contacts ? "true" : undefined },
    })
  )
);

// ---------------------------------------------------------------------------
// 邮件模版
// ---------------------------------------------------------------------------
const templateFields = {
  subject: z.string().optional().describe("主题，支持 {{.name}} 等变量"),
  subject_pool: z.array(z.string()).optional().describe("多主题池，发送时随机挑一个"),
  content: z.string().optional().describe("正文（纯文本或 HTML）"),
  html_content: z.string().optional(),
  text_content: z.string().optional(),
  description: z.string().optional(),
  category: z.string().optional(),
  status: z.string().optional(),
  variables: z.array(z.object({}).passthrough()).optional(),
};

tool(
  server,
  "list_templates",
  {
    title: "邮件模版列表",
    description: "按关键词或状态筛选模版列表。",
    inputSchema: {
      keyword: z.string().optional(),
      status: z.string().optional(),
    },
  },
  run(async (a) => callApi("GET", "/agent/templates", { query: a }))
);

tool(
  server,
  "create_template",
  {
    title: "新建邮件模版",
    description: "创建模版。正文支持 Go html/template 变量：{{.name}} {{.company}} {{.email}} {{.phone}} {{.position}} {{.industry}} 等；可用 subject_pool 做多主题轮换。",
    inputSchema: {
      name: z.string(),
      ...templateFields,
    },
  },
  run(async (a) => callApi("POST", "/agent/templates", { body: a }))
);

tool(
  server,
  "get_template",
  {
    title: "模版详情",
    description: "按 id 获取模版完整内容。",
    inputSchema: { id: z.string() },
  },
  run(async (a) => callApi("GET", `/agent/templates/${encodeURIComponent(a.id)}`))
);

tool(
  server,
  "update_template",
  {
    title: "修改邮件模版",
    description: "按 id 修改模版，只传要改的字段。",
    inputSchema: { id: z.string(), name: z.string().optional(), ...templateFields },
  },
  run(async ({ id, ...rest }) => callApi("PUT", `/agent/templates/${encodeURIComponent(id)}`, { body: rest }))
);

tool(
  server,
  "delete_template",
  {
    title: "删除邮件模版",
    description: "按 id 删除模版。",
    inputSchema: { id: z.string() },
  },
  run(async (a) => callApi("DELETE", `/agent/templates/${encodeURIComponent(a.id)}`))
);

tool(
  server,
  "preview_template",
  {
    title: "模版渲染预览",
    description: "用测试数据渲染模版，返回渲染后的 subject/html/text。发送前建议先预览。",
    inputSchema: {
      id: z.string(),
      data: z.record(z.any()).optional().describe('变量值，例如 {"name":"张三","company":"ACME"}'),
    },
  },
  run(async (a) =>
    callApi("POST", `/agent/templates/${encodeURIComponent(a.id)}/preview`, { body: a.data ? { data: a.data } : {} })
  )
);

// ---------------------------------------------------------------------------
// 发邮件与任务
// ---------------------------------------------------------------------------
tool(
  server,
  "send_email",
  {
    title: "单发邮件",
    description: "给指定收件人发一封邮件。可传 content 纯文本/HTML，或传 template_id 用模版渲染。",
    inputSchema: {
      to: z.string().describe("收件人，多个用逗号分隔"),
      subject: z.string().optional(),
      content: z.string().optional(),
      template_id: z.string().optional(),
      html: z.boolean().optional(),
      signature: z.string().optional(),
      from: z.string().optional().describe("指定发件箱邮箱，不传由邮箱池轮询"),
    },
  },
  run(async (a) => callApi("POST", "/agent/send", { body: a }))
);

tool(
  server,
  "broadcast",
  {
    title: "群发邮件",
    description: "按分组名/分组 id/邮箱列表/邮件模版创建群发任务。会发真实邮件：建议先传 start:false 建草稿核对，再调用 start_task。",
    inputSchema: {
      subject: z.string().optional(),
      content: z.string().optional(),
      template_id: z.string().optional(),
      template_ids: z.array(z.string()).optional().describe("多个模版轮流渲染，每个收件人收到其中一份"),
      categories: z.array(z.string()).optional().describe("分组名列表"),
      category_ids: z.array(z.string()).optional(),
      emails: z.array(z.string()).optional().describe("直接给一批邮箱，自动落入「API 快速群发」分组"),
      start: z.boolean().optional().describe("默认 true；false 只建草稿"),
      batch_size: z.number().int().optional().describe("1 为逐封，>1 密送，最大 100"),
      send_interval: z.number().int().optional().describe("每批间隔秒数"),
      html: z.boolean().optional(),
      name: z.string().optional(),
    },
  },
  run(async (a) => callApi("POST", "/agent/broadcast", { body: a }))
);

tool(
  server,
  "list_tasks",
  {
    title: "任务列表（我发布的）",
    description: "列出当前账号创建的全部群发任务，可按状态筛选。",
    inputSchema: {
      status: z.enum(["draft", "running", "paused", "completed", "failed"]).optional(),
      limit: z.number().int().optional().describe("默认 20，最大 100"),
    },
  },
  run(async (a) => callApi("GET", "/agent/tasks", { query: a }))
);

tool(
  server,
  "get_task",
  {
    title: "任务详情与进度",
    description: "返回状态、进度百分比与统计（total/sent/success/failed/bounced/opened/clicked）。",
    inputSchema: { id: z.string() },
  },
  run(async (a) => callApi("GET", `/agent/tasks/${encodeURIComponent(a.id)}`))
);

tool(
  server,
  "get_task_logs",
  {
    title: "逐封发送日志",
    description: "分页返回每封邮件的收件人、状态、失败原因与时间，可用于挑出失败的人重发。",
    inputSchema: {
      id: z.string(),
      page: z.number().int().optional(),
      page_size: z.number().int().optional(),
    },
  },
  run(async (a) =>
    callApi("GET", `/agent/tasks/${encodeURIComponent(a.id)}/logs`, {
      query: { page: a.page, page_size: a.page_size },
    })
  )
);

tool(
  server,
  "start_task",
  {
    title: "启动草稿任务",
    description: "把草稿状态的群发任务真正开始发送。",
    inputSchema: { id: z.string() },
  },
  run(async (a) => callApi("POST", `/agent/tasks/${encodeURIComponent(a.id)}/start`, { body: {} }))
);

tool(
  server,
  "stop_task",
  {
    title: "停止发送中的任务",
    description: "立即停止后续发送，已发出的邮件不会撤回。",
    inputSchema: { id: z.string() },
  },
  run(async (a) => callApi("POST", `/agent/tasks/${encodeURIComponent(a.id)}/stop`, { body: {} }))
);

// ---------------------------------------------------------------------------
// 收件箱
// ---------------------------------------------------------------------------
tool(
  server,
  "list_messages",
  {
    title: "收件列表",
    description: "分页列出收到的邮件（带 200 字摘要）。可按关键词、发件人、收件账号、未读、垃圾箱筛选。",
    inputSchema: {
      q: z.string().optional().describe("关键词，匹配主题/发件人/正文"),
      from: z.string().optional().describe("只看某发件人"),
      account: z.string().optional().describe("只看某收件账号"),
      unread: z.boolean().optional().describe("只看未读"),
      junk: z.boolean().optional().describe("是否包含垃圾箱（true 只看垃圾，false 排除垃圾）"),
      page: z.number().int().optional(),
      page_size: z.number().int().optional().describe("默认 20，最大 200"),
    },
  },
  run(async (a) =>
    callApi("GET", "/agent/messages", {
      query: {
        q: a.q,
        from: a.from,
        account: a.account,
        unread: a.unread ? "1" : undefined,
        junk: a.junk === false ? "0" : undefined,
        page: a.page,
        page_size: a.page_size,
      },
    })
  )
);

tool(
  server,
  "get_message",
  {
    title: "邮件全文",
    description: "按 id 获取收到的邮件全文（text 截断 2 万字、html 截断 3 万字）与附件信息。",
    inputSchema: { id: z.string() },
  },
  run(async (a) => callApi("GET", `/agent/messages/detail/${encodeURIComponent(a.id)}`))
);

tool(
  server,
  "search_messages",
  {
    title: "搜索收到的邮件",
    description: "按关键词或发件人邮箱搜索回信，返回 400 字摘要。",
    inputSchema: {
      q: z.string().optional(),
      email: z.string().optional().describe("只看与某人的往来"),
      limit: z.number().int().optional().describe("默认 20，最大 100"),
    },
  },
  run(async (a) => callApi("GET", "/agent/messages/search", { query: a }))
);

tool(
  server,
  "mark_message_read",
  {
    title: "标记邮件为已读",
    description: "按 id 把收到的邮件标记为已读。",
    inputSchema: { id: z.string() },
  },
  run(async (a) => callApi("POST", `/agent/messages/${encodeURIComponent(a.id)}/read`, { body: {} }))
);

// ---------------------------------------------------------------------------
// 启动
// ---------------------------------------------------------------------------
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`[manymail-mcp] ready · base=${BASE_URL} · auth=${session.token ? "configured" : "none (use login/register)"}`);
}

main().catch((err) => {
  console.error("[manymail-mcp] fatal:", err);
  process.exit(1);
});
