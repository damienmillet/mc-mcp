const origin =
  process.argv.slice(2).find((argument) => argument !== "--") || "http://localhost:3000";

const endpoint = new URL("/api/mcp", `${origin}/`);
const token = process.env.MCP_TOKEN;

async function rpc(payload) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(endpoint, { method: "POST", headers, body: JSON.stringify(payload) });
  if (res.status === 202) return { status: 202 };
  return { status: res.status, body: await res.json() };
}

async function main() {
  console.log("Connexion à", endpoint.toString());
  const init = await rpc({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: { protocolVersion: "2025-06-18", clientInfo: { name: "test-client", version: "1.0.0" }, capabilities: {} },
  });
  console.log("initialize:", JSON.stringify(init.body?.result ?? init));
  await rpc({ jsonrpc: "2.0", method: "notifications/initialized" });
  const tools = await rpc({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  console.log("tools:", tools.body?.result?.tools?.map((t) => t.name));
  const versions = await rpc({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "list_versions", arguments: {} } });
  console.log("list_versions:", versions.body?.result?.content?.[0]?.text);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
