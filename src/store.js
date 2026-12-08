import { dataIndex, manifestCache } from "../data/index.js";
import gamerulesFallback from "../knowledge/gamerules.json" with { type: "json" };
import { compareVersions, resolveVersion } from "./versionutil.js";

const GAMERULE_REGISTRY_SINCE = "1.21.11";

export function listVersionIds() {
  return Object.keys(dataIndex.versions);
}

export function getLatestReleaseId() {
  const releases = listVersionIds()
    .filter((id) => dataIndex.versions[id].meta?.type === "release")
    .sort((a, b) => compareVersions(b, a));
  return releases[0] || null;
}

export function resolveVersionId(requested) {
  return resolveVersion(requested, listVersionIds(), getLatestReleaseId());
}

export function getVersionBundle(id) {
  return dataIndex.versions[id] || null;
}

export function getVersionInfo(id) {
  const bundle = getVersionBundle(id);
  if (!bundle) return null;
  return {
    id,
    meta: bundle.meta,
    version: bundle.version,
  };
}

function stripPrefix(name) {
  return String(name).replace(/^minecraft:/, "");
}

function normalizeCommandNode(name, node) {
  const children = node.children ? Object.entries(node.children).map(([childName, child]) =>
    normalizeCommandNode(childName, child)
  ) : [];
  return {
    name: stripPrefix(name),
    type: node.type || (node.children ? "literal" : "argument"),
    executable: Boolean(node.executable),
    parser: node.parser ? stripPrefix(node.parser) : null,
    permission: node.permission ?? null,
    children,
  };
}

export function getCommandTree(versionId) {
  const bundle = getVersionBundle(versionId);
  if (!bundle?.commands) return null;
  const raw = bundle.commands;
  const normalized = {};
  for (const [name, node] of Object.entries(raw)) {
    normalized[stripPrefix(name)] = normalizeCommandNode(name, node);
  }
  return normalized;
}

export function listCommands(versionId, filter) {
  const tree = getCommandTree(versionId);
  if (!tree) return null;
  const names = Object.keys(tree);
  const filtered = filter
    ? names.filter((n) => n.toLowerCase().includes(String(filter).toLowerCase()))
    : names;
  return filtered
    .sort()
    .map((name) => ({
      name,
      permission: tree[name].permission,
      executable: tree[name].executable,
      hasChildren: tree[name].children.length > 0,
    }));
}

function collectUsages(node, prefix, depth, maxDepth, maxLines, lines) {
  if (lines.length >= maxLines || depth > maxDepth) return;
  const label = node.type === "literal" ? node.name : node.parser ? `<${node.name}:${node.parser}>` : `<${node.name}>`;
  const path = prefix ? `${prefix} ${label}` : label;
  if (node.executable) lines.push(`/${path}`);
  for (const child of node.children) {
    if (lines.length >= maxLines) return;
    collectUsages(child, path, depth + 1, maxDepth, maxLines, lines);
  }
}

export function getCommandDetails(versionId, command) {
  const tree = getCommandTree(versionId);
  if (!tree) return null;
  const name = stripPrefix(command).toLowerCase();
  const root = tree[name] || tree[Object.keys(tree).find((k) => k.toLowerCase() === name)];
  if (!root) return null;
  const lines = [];
  collectUsages(root, "", 0, 12, 100, lines);
  return {
    command: root.name,
    permission: root.permission,
    executable: root.executable,
    usages: lines.slice(0, 100),
    truncated: lines.length > 100,
    totalUsages: lines.length,
    tree: root,
  };
}

function normalizeRegistry(name, raw) {
  const regName = stripPrefix(name);
  if (Array.isArray(raw)) {
    return {
      name: regName,
      entries: raw.map((id, i) => ({ id: stripPrefix(id), protocol_id: null, index: i })),
      hasProtocolId: false,
    };
  }
  if (raw && typeof raw === "object" && raw.entries && typeof raw.entries === "object") {
    const entries = Object.entries(raw.entries).map(([id, value]) => ({
      id: stripPrefix(id),
      protocol_id: value && typeof value === "object" && "protocol_id" in value ? value.protocol_id : null,
    }));
    return { name: regName, entries, hasProtocolId: entries.some((e) => e.protocol_id !== null) };
  }
  return { name: regName, entries: [], hasProtocolId: false };
}

export function getRegistries(versionId) {
  const bundle = getVersionBundle(versionId);
  if (!bundle?.registries) return null;
  const out = {};
  for (const [name, raw] of Object.entries(bundle.registries)) {
    const reg = normalizeRegistry(name, raw);
    out[reg.name] = { name: reg.name, count: reg.entries.length, hasProtocolId: reg.hasProtocolId };
  }
  return out;
}

export function getRegistry(versionId, registry, filter, limit) {
  const bundle = getVersionBundle(versionId);
  if (!bundle?.registries) return null;
  const wanted = stripPrefix(registry).toLowerCase();
  const found = Object.entries(bundle.registries).find(([name]) => stripPrefix(name).toLowerCase() === wanted);
  if (!found) return null;
  const reg = normalizeRegistry(found[0], found[1]);
  let entries = reg.entries;
  if (filter) {
    const f = String(filter).toLowerCase();
    entries = entries.filter((e) => e.id.toLowerCase().includes(f));
  }
  const max = Math.min(Math.max(Number.parseInt(limit, 10) || 500, 1), 500);
  const total = entries.length;
  return {
    registry: reg.name,
    total,
    returned: Math.min(max, total),
    truncated: total > max,
    hasProtocolId: reg.hasProtocolId,
    entries: entries.slice(0, max),
  };
}

export function getGamerules(versionId) {
  const reg = getRegistry(versionId, "gamerule");
  if (reg) {
    return {
      source: "registries.json",
      naming: "snake_case",
      total: reg.total,
      gamerules: reg.entries.map((e) => ({ name: e.id, protocol_id: e.protocol_id })),
    };
  }
  const fallback = gamerulesFallback.gamerules.map((g) => ({
    name: g.oldName,
    newName: compareVersions(versionId, GAMERULE_REGISTRY_SINCE) >= 0 ? g.name : null,
    category: g.category,
    default: g.default,
    description: g.description,
  }));
  return {
    source: "knowledge/gamerules.json (fallback)",
    naming: "camelCase",
    total: fallback.length,
    gamerules: fallback,
  };
}

export function diffVersions(fromId, toId, registriesFilter) {
  const fromCommands = new Set(listCommands(fromId)?.map((c) => c.name) || []);
  const toCommands = new Set(listCommands(toId)?.map((c) => c.name) || []);
  const commands = {
    added: [...toCommands].filter((c) => !fromCommands.has(c)).sort(),
    removed: [...fromCommands].filter((c) => !toCommands.has(c)).sort(),
  };
  const fromRegs = getRegistries(fromId) || {};
  const toRegs = getRegistries(toId) || {};
  const regNames = new Set([...Object.keys(fromRegs), ...Object.keys(toRegs)]);
  const wanted = registriesFilter?.length ? registriesFilter.map((r) => stripPrefix(r).toLowerCase()) : [...regNames];
  const registries = {};
  for (const name of wanted) {
    const a = getRegistry(fromId, name);
    const b = getRegistry(toId, name);
    if (!a && !b) continue;
    const setA = new Set((a?.entries || []).map((e) => e.id));
    const setB = new Set((b?.entries || []).map((e) => e.id));
    registries[name] = {
      added: [...setB].filter((x) => !setA.has(x)).sort(),
      removed: [...setA].filter((x) => !setB.has(x)).sort(),
    };
  }
  const gameruleNote =
    compareVersions(fromId, GAMERULE_REGISTRY_SINCE) < 0 && compareVersions(toId, GAMERULE_REGISTRY_SINCE) >= 0
      ? "Gamerules renommees en snake_case au passage de la 1.21.11 (ex. keepInventory -> keep_inventory)."
      : null;
  return { from: fromId, to: toId, commands, registries, gameruleNote };
}

export function getDataStatus() {
  const ids = listVersionIds();
  const latest = getLatestReleaseId();
  const newestKnown = manifestCache?.latestRelease || null;
  const syncedAt = ids
    .map((id) => getVersionBundle(id)?.meta?.synced_at)
    .filter(Boolean)
    .sort()
    .pop() || null;
  return {
    bundledVersions: ids.sort((a, b) => compareVersions(b, a)),
    latestBundledRelease: latest,
    latestKnownRelease: newestKnown,
    stale: Boolean(newestKnown && latest && compareVersions(newestKnown, latest) > 0),
    lastSync: syncedAt,
    nextStep: newestKnown && latest && compareVersions(newestKnown, latest) > 0
      ? `Nouvelle release ${newestKnown} disponible : lancer scripts/sync.mjs`
      : null,
  };
}
