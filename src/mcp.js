import { toolDefinitions, callTool } from "./tools.js";

export const PROTOCOL_VERSION = "2025-06-18";
export const SERVER_INFO = { name: "mc-vanilla-knowledge", version: "0.1.0" };

const SUPPORTED_PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];

function jsonRpcResult(id, result) {
  return { jsonrpc: "2.0", id, result };
}

function jsonRpcError(id, code, message, data) {
  const error = { code, message };
  if (data !== undefined) error.data = data;
  return { jsonrpc: "2.0", id, error };
}

function validateArguments(schema, args) {
  if (!schema || typeof schema !== "object") return null;
  for (const req of schema.required || []) {
    if (!(req in args)) return `Paramètre requis manquant : '${req}'`;
  }
  for (const [key, rule] of Object.entries(schema.properties || {})) {
    const value = args[key];
    if (value === undefined) continue;
    const expected = rule.type;
    const actual = Array.isArray(value) ? "array" : value === null ? "null" : typeof value;
    const typeOk =
      expected === "integer" ? Number.isInteger(value)
      : expected === "number" ? typeof value === "number"
      : actual === expected;
    if (!typeOk) return `Paramètre '${key}' doit être de type ${expected} (reçu ${actual})`;
    if (expected === "string" && rule.enum && !rule.enum.includes(value)) {
      return `Paramètre '${key}' doit être l'une de ${rule.enum.join(", ")}`;
    }
  }
  return null;
}

function isNotification(payload) {
  return payload && payload.jsonrpc === "2.0" && payload.id === undefined;
}

function validateRequest(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return false;
  if (payload.jsonrpc !== "2.0") return false;
  if (typeof payload.method !== "string") return false;
  if (payload.id !== undefined && payload.id !== null && typeof payload.id !== "string" && typeof payload.id !== "number") return false;
  return true;
}

export async function handleSingle(payload) {
  if (!validateRequest(payload)) {
    return jsonRpcError(payload?.id ?? null, -32600, "Invalid Request");
  }
  const { id, method, params } = payload;
  if (isNotification(payload)) {
    if (method === "notifications/initialized" || method.startsWith("notifications/")) return null;
    return null;
  }
  switch (method) {
    case "initialize": {
      const requested = params?.protocolVersion;
      const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(requested) ? requested : PROTOCOL_VERSION;
      return jsonRpcResult(id, {
        protocolVersion,
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
      });
    }
    case "ping":
      return jsonRpcResult(id, {});
    case "tools/list":
      return jsonRpcResult(id, { tools: toolDefinitions });
    case "tools/call": {
      const name = params?.name;
      if (typeof name !== "string") {
        return jsonRpcError(id, -32602, "Invalid params: 'name' requis (string)");
      }
      const args = params?.arguments ?? {};
      if (typeof args !== "object" || Array.isArray(args) || args === null) {
        return jsonRpcError(id, -32602, "Invalid params: 'arguments' doit être un objet");
      }
      const definition = toolDefinitions.find((t) => t.name === name);
      if (!definition) {
        return jsonRpcError(id, -32602, `Tool inconnu : ${name}`, { available: toolDefinitions.map((t) => t.name) });
      }
      const validationError = validateArguments(definition.inputSchema, args);
      if (validationError) {
        return jsonRpcError(id, -32602, `Invalid params: ${validationError}`);
      }
      try {
        const result = await callTool(name, args);
        return jsonRpcResult(id, result);
      } catch (err) {
        return jsonRpcResult(id, {
          isError: true,
          content: [{ type: "text", text: JSON.stringify({ error: `Erreur interne: ${err?.message || String(err)}` }) }],
        });
      }
    }
    case "resources/list":
      return jsonRpcResult(id, { resources: [] });
    case "prompts/list":
      return jsonRpcResult(id, { prompts: [] });
    default:
      return jsonRpcError(id, -32601, `Method not found: ${method}`);
  }
}

export async function handleRpc(body) {
  if (Array.isArray(body)) {
    const responses = [];
    for (const item of body) {
      const response = await handleSingle(item);
      if (response !== null) responses.push(response);
    }
    return { status: responses.length === 0 ? 202 : 200, body: responses.length === 0 ? null : responses };
  }
  const response = await handleSingle(body);
  if (response === null) return { status: 202, body: null };
  return { status: 200, body: response };
}
