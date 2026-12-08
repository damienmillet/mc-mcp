#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { compareVersions } from "../src/versionutil.js";

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const DATA_DIR = join(ROOT, "data");
const VERSIONS_DIR = join(DATA_DIR, "versions");
const KNOWLEDGE_DIR = join(ROOT, "knowledge");

const MANIFEST_URL = "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";
const MCMETA_BASE = "https://raw.githubusercontent.com/misode/mcmeta/refs/tags";

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const versionsArg = args.filter((a) => !a.startsWith("--"));
const sourceFlag = (args.find((a) => a.startsWith("--source=")) || "").split("=")[1];

function log(...a) {
  console.log("[sync]", ...a);
}

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} pour ${url}`);
  return res.json();
}

async function fetchText(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} pour ${url}`);
  return res.text();
}

function javaAvailable() {
  try {
    execFileSync("java", ["-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

async function fetchManifest() {
  return fetchJson(MANIFEST_URL);
}

function mcmetaUrl(version, path) {
  return `${MCMETA_BASE}/${version}-summary/${path}`;
}

async function fetchMcmetaVersion(versionId) {
  const version = await fetchJson(mcmetaUrl(versionId, "version.json"));
  let commands = null;
  let registries = null;
  for (const p of ["commands/data.min.json", "commands.json"]) {
    try {
      commands = JSON.parse(await fetchText(mcmetaUrl(versionId, p)));
      break;
    } catch { /* essayer le chemin suivant */ }
  }
  for (const p of ["registries/data.min.json", "registries.json"]) {
    try {
      registries = JSON.parse(await fetchText(mcmetaUrl(versionId, p)));
      break;
    } catch { /* essayer le chemin suivant */ }
  }
  if (!commands || !registries) throw new Error(`Rapports mcmeta introuvables pour ${versionId}`);
  return { version, commands, registries, source: "mcmeta" };
}

function extractPackFormats(jarPath, tmp) {
  try {
    execFileSync("jar", ["xf", jarPath, "data/minecraft/pack.mcmeta", "assets/minecraft/pack.mcmeta"], { cwd: tmp, stdio: "ignore" });
    const data = JSON.parse(readFileSync(join(tmp, "data/minecraft/pack.mcmeta"), "utf8")).pack || {};
    const resource = JSON.parse(readFileSync(join(tmp, "assets/minecraft/pack.mcmeta"), "utf8")).pack || {};
    if (data.min_format != null && data.max_format != null) {
      return { dataMin: data.min_format, dataMax: data.max_format, resourceMin: resource.min_format, resourceMax: resource.max_format };
    }
    if (data.pack_format != null) {
      return { data: data.pack_format, resource: resource.pack_format };
    }
  } catch { /* pack.mcmeta illisible ou absent : ignoré */ }
  return null;
}

async function fetchJarVersion(versionId, versionJson) {
  const jarUrl = versionJson?.downloads?.server?.url;
  if (!jarUrl) throw new Error(`Pas de jar serveur pour ${versionId}`);
  const tmp = join(ROOT, ".sync-tmp", versionId);
  mkdirSync(tmp, { recursive: true });
  const jarPath = join(tmp, "server.jar");
  const outDir = join(tmp, "reports");
  log(`téléchargement du jar ${versionId}...`);
  const res = await fetch(jarUrl);
  if (!res.ok) throw new Error(`HTTP ${res.status} pour le jar`);
  writeFileSync(jarPath, Buffer.from(await res.arrayBuffer()));
  log("exécution du data generator Mojang...");
  try {
    execFileSync(
      "java",
      ["-DbundlerMainClass=net.minecraft.data.Main", "-jar", jarPath, "--reports", "--output", outDir],
      { stdio: "inherit" }
    );
  } catch {
    log("bundled jar indisponible, tentative classe principale historique...");
    execFileSync("java", ["-cp", jarPath, "net.minecraft.data.Main", "--server", "--reports", "--output", outDir], {
      stdio: "inherit",
    });
  }
  const read = (p) => JSON.parse(readFileSync(join(outDir, "generated", "reports", p), "utf8"));
  const commands = read("commands.json");
  const registries = read("registries.json");
  const packFormats = extractPackFormats(jarPath, tmp);
  rmSync(tmp, { recursive: true, force: true });
  return { version: versionJson, commands, registries, packFormats, source: "jar" };
}

function writeVersion(id, data) {
  const dir = join(VERSIONS_DIR, id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "commands.json"), JSON.stringify(data.commands));
  writeFileSync(join(dir, "registries.json"), JSON.stringify(data.registries));
  writeFileSync(join(dir, "version.json"), JSON.stringify(data.version, null, 2));
  if (data.packFormats) {
    writeFileSync(join(dir, "pack.json"), JSON.stringify(data.packFormats, null, 2));
  }
  const meta = {
    id,
    type: data.version?.type || "release",
    release_time: data.version?.release_time || null,
    source: data.source,
    synced_at: new Date().toISOString(),
  };
  writeFileSync(join(dir, "meta.json"), JSON.stringify(meta, null, 2));
  log(`version ${id} écrite (source=${data.source})`);
}

function regenerateIndex() {
  const ids = readdirSync(VERSIONS_DIR).filter((d) => existsSync(join(VERSIONS_DIR, d, "meta.json"))).sort();
  const lines = ["// AUTO-GÉNÉRÉ par scripts/sync.mjs — ne pas modifier à la main."];
  const imports = [];
  const entries = [];
  for (const id of ids) {
    const v = id.replace(/[^a-zA-Z0-9]/g, "");
    for (const f of ["commands", "registries", "version", "meta"]) {
      imports.push(`import ${f}${v} from "./versions/${id}/${f}.json" with { type: "json" };`);
    }
    entries.push(`    "${id}": { commands: commands${v}, registries: registries${v}, version: version${v}, meta: meta${v} },`);
  }
  imports.push('import manifestCache from "./manifest-cache.json" with { type: "json" };');
  lines.push(...imports, "", "export const dataIndex = {", "  versions: {", ...entries, "  },", "};", "", "export { manifestCache };", "");
  writeFileSync(join(DATA_DIR, "index.js"), lines.join("\n"));
  log("data/index.js régénéré");
}

async function updateManifestCache(manifest) {
  const releases = manifest.versions.filter((v) => v.type === "release").map((v) => v.id);
  const snapshots = manifest.versions.filter((v) => v.type === "snapshot").map((v) => v.id);
  const cache = {
    fetchedAt: new Date().toISOString(),
    latestRelease: manifest.latest.release,
    latestSnapshot: manifest.latest.snapshot,
    knownReleases: releases,
    knownSnapshots: snapshots,
  };
  const cachePath = join(DATA_DIR, "manifest-cache.json");
  let previous = null;
  try {
    previous = JSON.parse(readFileSync(cachePath, "utf8"));
  } catch { /* cache absent ou illisible : on le réécrit */ }
  const { fetchedAt: _prevFetchedAt, ...prevContent } = previous || {};
  const { fetchedAt: _newFetchedAt, ...newContent } = cache;
  if (previous && JSON.stringify(prevContent) === JSON.stringify(newContent)) {
    log("manifest-cache.json inchangé hors fetchedAt : fichier non réécrit");
    return cache;
  }
  writeFileSync(cachePath, JSON.stringify(cache, null, 2));
  log(`manifest-cache.json mis à jour (latest=${cache.latestRelease})`);
  return cache;
}

function bundledVersionIds() {
  return existsSync(VERSIONS_DIR)
    ? readdirSync(VERSIONS_DIR).filter((d) => existsSync(join(VERSIONS_DIR, d, "meta.json")))
    : [];
}

function readJsonSafe(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

function buildPackFormats() {
  const prev = readJsonSafe(join(KNOWLEDGE_DIR, "pack-formats.json"));
  const prevByVersion = new Map((prev?.packFormats || []).map((r) => [r.version, r]));
  const rows = [];
  for (const id of bundledVersionIds().sort(compareVersions)) {
    const pack = readJsonSafe(join(VERSIONS_DIR, id, "pack.json"));
    if (pack) {
      rows.push({ version: id, ...pack });
      continue;
    }
    const versionJson = readJsonSafe(join(VERSIONS_DIR, id, "version.json"));
    if (versionJson?.data_pack_version != null && versionJson.data_pack_version_minor == null) {
      rows.push({ version: id, data: versionJson.data_pack_version, resource: versionJson.resource_pack_version });
    } else if (prevByVersion.has(id)) {
      rows.push(prevByVersion.get(id));
    } else {
      log(`pack-formats: ${id} sans pack.json ni pack_format classique — ligne ignorée`);
    }
  }
  return {
    note: "Table auto-générée par scripts/sync.mjs à partir des rapports officiels (pack.mcmeta du jar, ou version.json). pack_format jusqu'à la 1.21.8 inclus ; min_format/max_format depuis la snapshot 25w31a (cycle 1.21.9). Ne pas modifier à la main.",
    generatedBy: "scripts/sync.mjs",
    packFormats: rows,
  };
}

function buildGamerules() {
  const ids = bundledVersionIds().sort((a, b) => compareVersions(b, a));
  let newest = null;
  for (const id of ids) {
    const regs = readJsonSafe(join(VERSIONS_DIR, id, "registries.json"));
    if (Array.isArray(regs?.game_rule)) {
      newest = { id, names: regs.game_rule };
      break;
    }
  }
  if (!newest) return null;
  const prev = readJsonSafe(join(KNOWLEDGE_DIR, "gamerules.json"));
  const prevByName = new Map((prev?.gamerules || []).map((g) => [g.name, g]));
  const gamerules = newest.names
    .map((name) => prevByName.get(name) || { name, oldName: null, category: "misc", default: null, description: "" })
    .sort((a, b) => a.name.localeCompare(b.name));
  return {
    note: `Fallback pour les versions < 1.21.11 (le registre game_rule du rapport registries.json n'existe qu'à partir de la 1.21.11). Noms auto-générés depuis la version ${newest.id} ; oldName = camelCase historique, name = snake_case depuis la 1.21.11. Ne pas modifier à la main.`,
    generatedBy: "scripts/sync.mjs",
    gamerules,
  };
}

function regenerateKnowledge(checkOnly) {
  const targets = [
    ["pack-formats.json", buildPackFormats()],
    ["gamerules.json", buildGamerules()],
  ].filter(([, content]) => content);
  for (const [file, content] of targets) {
    const path = join(KNOWLEDGE_DIR, file);
    const current = readJsonSafe(path);
    if (checkOnly) {
      log(`knowledge/${file} ${JSON.stringify(current) === JSON.stringify(content) ? "à jour" : "EN DÉRIVE (non réécrit, --check)"}`);
    } else {
      writeFileSync(path, JSON.stringify(content, null, 2) + "\n");
      log(`knowledge/${file} régénéré`);
    }
  }
}

async function main() {
  const checkOnly = flags.has("--check");
  const prune = flags.has("--prune");
  const wantSnapshot = flags.has("--snapshot");
  const force = flags.has("--force");
  const removeAll = flags.has("--remove-all");
  const removeArg = (args.find((a) => a.startsWith("--remove=")) || "").split("=")[1];
  const rangeArg = (args.find((a) => a.startsWith("--range=")) || "").split("=")[1];
  const searchArg = (args.find((a) => a.startsWith("--search=")) || "").split("=").slice(1).join("=");
  const manifest = await fetchManifest();

  const bundled = existsSync(VERSIONS_DIR) ? readdirSync(VERSIONS_DIR) : [];

  if (searchArg) {
    const needle = searchArg.toLowerCase();
    const matches = manifest.versions.filter((v) => v.id.toLowerCase().includes(needle));
    if (matches.length === 0) {
      log(`aucune version du manifest ne correspond à "${searchArg}"`);
    } else {
      for (const v of matches) {
        log(`${v.id} (${v.type}) — ${bundled.includes(v.id) ? "bundlée" : "non bundlée"}`);
      }
      log(`${matches.length} version(s) trouvée(s) pour "${searchArg}"`);
    }
    return;
  }

  if (!checkOnly) {
  if (removeAll) {
    for (const id of bundled) {
      rmSync(join(VERSIONS_DIR, id), { recursive: true, force: true });
      log(`version ${id} supprim\u00e9e (--remove-all)`);
    }
  }

  if (removeArg) {
    for (const id of removeArg.split(",").map((s) => s.trim()).filter(Boolean)) {
      const dir = join(VERSIONS_DIR, id);
      if (existsSync(dir)) {
        rmSync(dir, { recursive: true, force: true });
        log(`version ${id} supprim\u00e9e (--remove)`);
      } else {
        log(`version ${id} absente, rien \u00e0 supprimer`);
      }
    }
  }
  }

  let targets = versionsArg;
  if (flags.has("--all-missing")) {
    const bundledNow = existsSync(VERSIONS_DIR) ? readdirSync(VERSIONS_DIR) : [];
    targets = manifest.versions.map((v) => v.id).filter((t) => !bundledNow.includes(t));
  } else if (targets.length === 0 && rangeArg) {
    const [from, to] = rangeArg.split(",").map((s) => s.trim());
    const ids = manifest.versions.map((v) => v.id);
    const i = ids.indexOf(from);
    const j = ids.indexOf(to);
    if (i === -1 || j === -1) {
      const unknown = [from, to].filter((x) => !ids.includes(x));
      log(`--range: borne(s) inconnue(s) du manifest : ${unknown.join(", ")}`);
      targets = [];
    } else {
      const [lo, hi] = [Math.min(i, j), Math.max(i, j)];
      targets = ids.slice(lo, hi + 1);
    }
  } else if (targets.length === 0 && !removeArg && !removeAll) {
    targets = [wantSnapshot ? manifest.latest.snapshot : manifest.latest.release];
  }

  if (flags.has("--release")) {
    const releaseIds = new Set(manifest.versions.filter((v) => v.type === "release").map((v) => v.id));
    targets = targets.filter((t) => releaseIds.has(t));
  }

  const missing = force ? targets : targets.filter((t) => !bundled.includes(t));
  if (checkOnly) {
    log(`versions demandées : ${targets.join(", ")}`);
    log(`manquantes (non bundlées) : ${missing.join(", ") || "aucune"}`);
    regenerateKnowledge(true);
    return;
  }

  await updateManifestCache(manifest);

  const source = sourceFlag || (javaAvailable() ? "jar" : "mcmeta");
  log(`source = ${source}`);
  for (const id of missing) {
    const meta = manifest.versions.find((v) => v.id === id);
    if (!meta) {
      log(`version ${id} inconnue du manifest, ignorée`);
      continue;
    }
    try {
      const versionJson = await fetchJson(meta.url);
      const data = source === "jar" ? await fetchJarVersion(id, versionJson) : await fetchMcmetaVersion(id);
      writeVersion(id, data);
    } catch (err) {
      log(`échec pour ${id} (source=${source}) : ${err.message}`);
      if (source === "jar") {
        log("fallback mcmeta...");
        const data = await fetchMcmetaVersion(id);
        writeVersion(id, data);
      }
    }
  }

  if (prune) {
    const keep = new Set(targets);
    for (const id of bundled) {
      if (!keep.has(id)) {
        rmSync(join(VERSIONS_DIR, id), { recursive: true, force: true });
        log(`version ${id} supprimée (--prune)`);
      }
    }
  }

  regenerateIndex();
  regenerateKnowledge(false);
  log("terminé");
}

main().catch((err) => {
  console.error("[sync] erreur:", err.message);
  process.exitCode = 1;
});
