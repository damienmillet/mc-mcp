import datapacks from "../knowledge/datapacks.json" with { type: "json" };
import resourcepacks from "../knowledge/resourcepacks.json" with { type: "json" };
import concepts from "../knowledge/concepts.json" with { type: "json" };
import { compareVersions } from "./versionutil.js";

const CATEGORIES = {
  datapack: datapacks,
  resourcepack: resourcepacks,
  concept: concepts,
};

function allEntries() {
  return Object.entries(CATEGORIES).flatMap(([category, list]) =>
    (list.entries || []).map((entry) => ({ ...entry, category: entry.category || category }))
  );
}

function tokenize(text) {
  return String(text || "")
    .toLowerCase()
    .split(/[^a-z0-9_]+/)
    .filter(Boolean);
}

function scoreEntry(entry, tokens) {
  if (tokens.length === 0) return 0;
  let score = 0;
  const haystack = {
    id: String(entry.id || "").toLowerCase(),
    title: String(entry.title || "").toLowerCase(),
    summary: String(entry.summary || "").toLowerCase(),
    keywords: (entry.keywords || []).map((k) => String(k).toLowerCase()),
  };
  for (const token of tokens) {
    if (haystack.id === token || haystack.id.split(".").includes(token)) score += 5;
    if (haystack.title.includes(token)) score += 3;
    if (haystack.keywords.some((k) => k === token || k.includes(token))) score += 4;
    if (haystack.summary.includes(token)) score += 1;
  }
  return score;
}

function availableIn(entry, version) {
  if (!version) return true;
  if (entry.since && compareVersions(version, entry.since) < 0) return false;
  if (entry.until && compareVersions(version, entry.until) > 0) return false;
  return true;
}

export function searchKnowledge(query, category, version) {
  const tokens = tokenize(query);
  let entries = allEntries();
  if (category) {
    const cat = String(category).toLowerCase();
    entries = entries.filter((e) => e.category.toLowerCase() === cat);
  }
  if (version) entries = entries.filter((e) => availableIn(e, version));
  const scored = entries
    .map((entry) => ({ entry, score: scoreEntry(entry, tokens) }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score);
  return scored.map((r) => ({
    id: r.entry.id,
    title: r.entry.title,
    category: r.entry.category,
    summary: r.entry.summary,
    since: r.entry.since,
    until: r.entry.until,
    score: r.score,
  }));
}

export function getKnowledge(id) {
  const entry = allEntries().find((e) => e.id === id);
  return entry || null;
}

export function listKnowledge(category) {
  let entries = allEntries();
  if (category) {
    const cat = String(category).toLowerCase();
    entries = entries.filter((e) => e.category.toLowerCase() === cat);
  }
  const byCategory = {};
  for (const entry of entries) {
    byCategory[entry.category] = byCategory[entry.category] || [];
    byCategory[entry.category].push({
      id: entry.id,
      title: entry.title,
      summary: entry.summary,
      since: entry.since,
      until: entry.until,
    });
  }
  return { total: entries.length, categories: byCategory };
}
