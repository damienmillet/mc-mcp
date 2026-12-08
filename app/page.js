import { toolDefinitions } from "../src/tools.js";
import * as store from "../src/store.js";

export const dynamic = "force-dynamic";

export default function Home() {
  const status = store.getDataStatus();
  return (
    <main style={{ fontFamily: "system-ui, sans-serif", maxWidth: 880, margin: "2rem auto", padding: "0 1rem", lineHeight: 1.6 }}>
      <h1>Minecraft Vanilla Knowledge — Serveur MCP</h1>
      <p>
        Endpoint MCP (Streamable HTTP, stateless, JSON-RPC 2.0) : <code>POST /api/mcp</code>. Statut :{" "}
        <code>GET /api/health</code>.
      </p>
      <h2>Versions bundlées</h2>
      <ul>
        {status.bundledVersions.map((v) => (
          <li key={v}>
            <code>{v}</code> ({store.getVersionBundle(v)?.meta?.type || "?"})
          </li>
        ))}
      </ul>
      <p>
        Dernière release bundlée : <code>{status.latestBundledRelease}</code> — dernière release connue du jeu :{" "}
        <code>{status.latestKnownRelease}</code>
        {status.stale ? " (sync nécessaire)" : ""}. Dernier sync : <code>{status.lastSync || "inconnu"}</code>.
      </p>
      <h2>Outils exposés ({toolDefinitions.length})</h2>
      <ul>
        {toolDefinitions.map((t) => (
          <li key={t.name}>
            <code>{t.name}</code> — {t.description}
          </li>
        ))}
      </ul>
      <h2>Authentification</h2>
      <p>
        Si la variable d&apos;environnement <code>MCP_TOKEN</code> est définie : <code>Authorization: Bearer &lt;token&gt;</code> ou{" "}
        <code>?token=&lt;token&gt;</code> requis. Sinon l&apos;endpoint est public.
      </p>
    </main>
  );
}
