// 本地冒烟测试：启动 MCP server，列出工具数量，并对公开接口（presets）调一次真实请求。
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fileURLToPath } from "node:url";

const transport = new StdioClientTransport({
  command: process.execPath,
  args: [fileURLToPath(new URL("../src/index.js", import.meta.url))],
  env: { ...process.env, MANYMAIL_BASE_URL: process.env.MANYMAIL_BASE_URL || "https://api.hzhigzho.cn/api/v1" },
});
const client = new Client({ name: "smoke", version: "1.0.0" });
await client.connect(transport);

const { tools } = await client.listTools();
console.log("tools:", tools.length);
console.log(tools.map((t) => t.name).join(", "));

const res = await client.callTool({ name: "presets", arguments: { email: "you@qq.com" } });
console.log("presets isError:", !!res.isError);
console.log(res.content?.[0]?.text?.slice(0, 400));

await client.close();
