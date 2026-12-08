import { handleRpc } from "../../../src/mcp.js";

function isAuthorized(request) {
  const token = process.env.MCP_TOKEN;
  if (!token) return true;
  const header = request.headers.get("authorization") || "";
  if (header === `Bearer ${token}`) return true;
  const url = new URL(request.url);
  return url.searchParams.get("token") === token;
}

export async function POST(request) {
  if (!isAuthorized(request)) {
    return Response.json({ error: "Unauthorized: MCP_TOKEN requis (Authorization: Bearer <token> ou ?token=)." }, { status: 401 });
  }
  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json(
      { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } },
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }
  const { status, body: responseBody } = await handleRpc(body);
  if (status === 202) {
    return new Response(null, { status: 202 });
  }
  return Response.json(responseBody, { status, headers: { "Content-Type": "application/json" } });
}

export async function GET() {
  return Response.json({ error: "Method Not Allowed: utilisez POST (Streamable HTTP stateless)." }, { status: 405 });
}
