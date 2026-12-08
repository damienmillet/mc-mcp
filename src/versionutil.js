export function parseVersion(id) {
  const parts = String(id).split(".");
  const nums = parts.map((p) => {
    const n = Number.parseInt(p, 10);
    return Number.isNaN(n) ? 0 : n;
  });
  return nums;
}

export function compareVersions(a, b) {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const va = pa[i] || 0;
    const vb = pb[i] || 0;
    if (va !== vb) return va < vb ? -1 : 1;
  }
  return 0;
}

export function isVersionAtLeast(version, target) {
  return compareVersions(version, target) >= 0;
}

function sortVersionsDesc(ids) {
  return [...ids].sort((a, b) => compareVersions(b, a));
}

export function resolveVersion(requested, available, latestReleaseId) {
  const ids = [...available];
  if (!requested || requested === "latest") {
    if (latestReleaseId && ids.includes(latestReleaseId)) return latestReleaseId;
    const releases = sortVersionsDesc(ids);
    return releases[0] || null;
  }
  if (ids.includes(requested)) return requested;
  const prefix = `${requested}.`;
  const matches = sortVersionsDesc(ids.filter((id) => id.startsWith(prefix)));
  if (matches.length > 0) return matches[0];
  const exactPrefix = ids.filter((id) => id === requested || id.startsWith(prefix));
  if (exactPrefix.length > 0) return sortVersionsDesc(exactPrefix)[0];
  return null;
}
