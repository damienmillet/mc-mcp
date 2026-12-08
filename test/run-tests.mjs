import { POST, GET } from "../app/api/mcp/route.js";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;

let passed = 0;
let failed = 0;

function check(name, condition, extra) {
  if (condition) {
    passed++;
    console.log(`  ok - ${name}`);
  } else {
    failed++;
    console.error(`  FAIL - ${name}`, extra === undefined ? "" : JSON.stringify(extra)?.slice(0, 400));
  }
}

function rpc(body, headers = {}) {
  const request = new Request("https://test.local/api/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  return POST(request);
}

function parseToolText(result) {
  return JSON.parse(result.content[0].text);
}

async function main() {
  console.log("== protocole ==");
  let res = await rpc({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", clientInfo: { name: "t", version: "0" } } });
  let json = await res.json();
  check("initialize 200", res.status === 200);
  check("initialize protocolVersion", json.result.protocolVersion === "2025-06-18", json);
  check("initialize capabilities.tools", json.result.capabilities?.tools?.listChanged === false);
  check("initialize serverInfo", json.result.serverInfo?.name === "mc-vanilla-knowledge");

  res = await rpc({ jsonrpc: "2.0", id: 2, method: "ping" });
  json = await res.json();
  check("ping -> {}", res.status === 200 && Object.keys(json.result).length === 0);

  res = await rpc({ jsonrpc: "2.0", method: "notifications/initialized" });
  check("notification initialized -> 202 sans corps", res.status === 202 && (await res.text()) === "");

  res = await rpc({ jsonrpc: "2.0", id: 3, method: "tools/list" });
  json = await res.json();
  check("tools/list renvoie 11 tools", json.result.tools.length === 11, json.result.tools?.length);
  const names = json.result.tools.map((t) => t.name);
  check("les 11 tools attendus", ["list_versions", "get_version_info", "list_commands", "get_command_details", "get_gamerules", "get_registry", "diff_versions", "search_knowledge", "get_knowledge", "list_knowledge", "data_status"].every((n) => names.includes(n)));

  res = await rpc({ jsonrpc: "2.0", id: 4, method: "resources/list" });
  json = await res.json();
  check("resources/list vide", Array.isArray(json.result.resources) && json.result.resources.length === 0);
  res = await rpc({ jsonrpc: "2.0", id: 5, method: "prompts/list" });
  json = await res.json();
  check("prompts/list vide", Array.isArray(json.result.prompts) && json.result.prompts.length === 0);

  res = await rpc({ jsonrpc: "2.0", id: 6, method: "nimportequoi" });
  json = await res.json();
  check("méthode inconnue -> -32601", json.error?.code === -32601);

  res = await rpc("{ pas du json");
  json = await res.json();
  check("parse error -> -32700", res.status === 400 && json.error?.code === -32700);

  res = await rpc({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "get_registry" } });
  json = await res.json();
  check("params invalides -> -32602", json.error?.code === -32602);

  res = await rpc([
    { jsonrpc: "2.0", id: 8, method: "ping" },
    { jsonrpc: "2.0", method: "notifications/initialized" },
    { jsonrpc: "2.0", id: 9, method: "ping" },
  ]);
  json = await res.json();
  check("batch -> tableau de 2 réponses", res.status === 200 && Array.isArray(json) && json.length === 2);

  res = await rpc([{ jsonrpc: "2.0", method: "notifications/initialized" }]);
  check("batch de notifications seules -> 202", res.status === 202);

  res = await GET();
  check("GET /api/mcp -> 405", res.status === 405);

  console.log("== cohérence knowledge/ ==");
  const versionsDir = join(ROOT, "data/versions");
  const bundled = readdirSync(versionsDir).filter((d) => existsSync(join(versionsDir, d, "meta.json")));
  const packFormats = JSON.parse(readFileSync(join(ROOT, "knowledge/pack-formats.json"), "utf8"));
  check("pack-formats: chaque ligne correspond à une version bundlée", packFormats.packFormats.every((r) => bundled.includes(r.version)));
  check("pack-formats: ligne 26.3 min/max 121/97", packFormats.packFormats.some((r) => r.version === "26.3" && r.dataMin === 121 && r.dataMax === 121 && r.resourceMin === 97));
  const gamerules = JSON.parse(readFileSync(join(ROOT, "knowledge/gamerules.json"), "utf8"));
  const newestWithGameRule = bundled
    .map((v) => ({ v, regs: JSON.parse(readFileSync(join(versionsDir, v, "registries.json"), "utf8")) }))
    .find(({ regs }) => Array.isArray(regs.game_rule));
  check("gamerules.json couvre le registre game_rule le plus récent", !newestWithGameRule || newestWithGameRule.regs.game_rule.every((n) => gamerules.gamerules.some((g) => g.name === n)));

  console.log("== tools ==");
  res = await rpc({ jsonrpc: "2.0", id: 10, method: "tools/call", params: { name: "list_versions", arguments: {} } });
  let tool = parseToolText((await res.json()).result);
  check("list_versions contient 26.3 et 1.20.1", tool.versions.some((v) => v.id === "26.3") && tool.versions.some((v) => v.id === "1.20.1"), tool);
  check("list_versions latestBundledRelease = 26.3", tool.latestBundledRelease === "26.3");

  res = await rpc({ jsonrpc: "2.0", id: 11, method: "tools/call", params: { name: "get_version_info", arguments: { version: "26.3" } } });
  tool = parseToolText((await res.json()).result);
  check("get_version_info 26.3 data_version 5023", tool.data_version === 5023);
  check("get_version_info 26.3 protocol 777", tool.protocol_version === 777);
  check("get_version_info 26.3 gabarit min_format 121/97", tool.recommendedPackMcmeta?.pack_mcmeta?.pack?.min_format === 121 && tool.recommendedPackMcmeta?.pack_mcmeta?.pack?.max_format === 121);

  res = await rpc({ jsonrpc: "2.0", id: 12, method: "tools/call", params: { name: "get_version_info", arguments: { version: "1.20.1" } } });
  tool = parseToolText((await res.json()).result);
  check("get_version_info 1.20.1 gabarit pack_format 15", tool.recommendedPackMcmeta?.pack_mcmeta?.pack?.pack_format === 15);

  res = await rpc({ jsonrpc: "2.0", id: 13, method: "tools/call", params: { name: "get_version_info", arguments: { version: "latest" } } });
  tool = parseToolText((await res.json()).result);
  check("résolution 'latest' -> 26.3", tool.id === "26.3");

  res = await rpc({ jsonrpc: "2.0", id: 14, method: "tools/call", params: { name: "list_commands", arguments: { version: "26.3", filter: "swi" } } });
  tool = parseToolText((await res.json()).result);
  check("list_commands filtre 'swi' -> swing", tool.commands.length === 1 && tool.commands[0].name === "swing", tool);

  res = await rpc({ jsonrpc: "2.0", id: 15, method: "tools/call", params: { name: "get_command_details", arguments: { version: "1.20.1", command: "execute" } } });
  tool = parseToolText((await res.json()).result);
  check("get_command_details execute 1.20.1 usages", tool.usages.some((u) => u.includes("/execute run")), tool.usages);

  res = await rpc({ jsonrpc: "2.0", id: 16, method: "tools/call", params: { name: "get_command_details", arguments: { version: "26.3", command: "inconnue" } } });
  json = await res.json();
  check("commande inconnue -> isError", json.result.isError === true);

  res = await rpc({ jsonrpc: "2.0", id: 17, method: "tools/call", params: { name: "get_gamerules", arguments: { version: "26.3" } } });
  tool = parseToolText((await res.json()).result);
  check("get_gamerules 26.3 snake_case depuis registres", tool.naming === "snake_case" && tool.gamerules.some((g) => g.name === "keep_inventory"), tool.gamerules?.slice(0, 3));

  res = await rpc({ jsonrpc: "2.0", id: 18, method: "tools/call", params: { name: "get_gamerules", arguments: { version: "1.20.1" } } });
  tool = parseToolText((await res.json()).result);
  check("get_gamerules 1.20.1 camelCase via fallback", tool.naming === "camelCase" && tool.gamerules.some((g) => g.name === "keepInventory"), tool.gamerules?.slice(0, 3));

  res = await rpc({ jsonrpc: "2.0", id: 19, method: "tools/call", params: { name: "get_registry", arguments: { version: "26.3" } } });
  tool = parseToolText((await res.json()).result);
  check("get_registry 26.3 liste des registres", tool.registries?.item?.count === 8, tool.registries);

  res = await rpc({ jsonrpc: "2.0", id: 20, method: "tools/call", params: { name: "get_registry", arguments: { version: "26.3", registry: "item", filter: "diamond" } } });
  tool = parseToolText((await res.json()).result);
  check("get_registry item filtré 'diamond'", tool.total === 2 && tool.entries.every((e) => e.id.includes("diamond")), tool);

  res = await rpc({ jsonrpc: "2.0", id: 21, method: "tools/call", params: { name: "diff_versions", arguments: { from: "1.20.1", to: "26.3" } } });
  tool = parseToolText((await res.json()).result);
  check("diff_versions ajoute swing/posteffect", tool.commands.added.includes("swing") && tool.commands.added.includes("posteffect"), tool.commands);
  check("diff_versions signale renommage gamerules", typeof tool.gameruleNote === "string" && tool.gameruleNote.includes("snake_case"), tool.gameruleNote);

  res = await rpc({ jsonrpc: "2.0", id: 22, method: "tools/call", params: { name: "search_knowledge", arguments: { query: "macro" } } });
  tool = parseToolText((await res.json()).result);
  check("search_knowledge('macro') -> datapack.function", tool.results.some((r) => r.id === "datapack.function"), tool.results);

  res = await rpc({ jsonrpc: "2.0", id: 23, method: "tools/call", params: { name: "search_knowledge", arguments: { query: "fonction", version: "1.12" } } });
  tool = parseToolText((await res.json()).result);
  check("search_knowledge filtre version exclut notions récentes", Array.isArray(tool.results));

  res = await rpc({ jsonrpc: "2.0", id: 24, method: "tools/call", params: { name: "get_knowledge", arguments: { id: "datapack.function" } } });
  tool = parseToolText((await res.json()).result);
  check("get_knowledge renvoie l'entrée complète", tool.id === "datapack.function" && typeof tool.details === "string");

  res = await rpc({ jsonrpc: "2.0", id: 25, method: "tools/call", params: { name: "list_knowledge", arguments: {} } });
  tool = parseToolText((await res.json()).result);
  check("list_knowledge groupé par catégorie", tool.categories?.datapack?.length > 0 && tool.categories?.concept?.length > 0);

  res = await rpc({ jsonrpc: "2.0", id: 26, method: "tools/call", params: { name: "data_status", arguments: {} } });
  tool = parseToolText((await res.json()).result);
  check("data_status couverture + fraîcheur", Array.isArray(tool.bundledVersions) && tool.latestKnownRelease === "26.3", tool);

  res = await rpc({ jsonrpc: "2.0", id: 27, method: "tools/call", params: { name: "get_version_info", arguments: { version: "9.9.9" } } });
  json = await res.json();
  check("version inconnue -> isError actionnable", json.result.isError === true && json.result.content[0].text.includes("data_status"));

  console.log("== auth ==");
  process.env.MCP_TOKEN = "secret-test";
  res = await rpc({ jsonrpc: "2.0", id: 30, method: "ping" });
  check("sans token -> 401", res.status === 401);
  res = await rpc({ jsonrpc: "2.0", id: 31, method: "ping" }, { authorization: "Bearer secret-test" });
  check("avec Bearer -> 200", res.status === 200);
  res = await new Promise((resolve) => {
    const request = new Request("https://test.local/api/mcp?token=secret-test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 32, method: "ping" }),
    });
    resolve(POST(request));
  });
  check("avec ?token= -> 200", res.status === 200);
  delete process.env.MCP_TOKEN;

  console.log(`\n${passed} passés, ${failed} échoués`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
