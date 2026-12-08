import * as store from "./store.js";
import * as knowledge from "./knowledge.js";
import packFormats from "../knowledge/pack-formats.json" with { type: "json" };
import { compareVersions } from "./versionutil.js";

const VERSION_ARG = {
  type: "string",
  description: 'Version cible : "latest", "1.21.4", "26.3", ou préfixe "1.21" (résolu vers la 1.21.x bundlée la plus récente).',
};

function businessError(message) {
  return { isError: true, content: [{ type: "text", text: JSON.stringify({ error: message }) }] };
}

function ok(payload) {
  return { content: [{ type: "text", text: JSON.stringify(payload, null, 2) }] };
}

function requireVersion(args) {
  const id = store.resolveVersionId(args.version);
  if (!id) {
    return { error: `Version inconnue : ${args.version}. Versions bundlées : ${store.listVersionIds().join(", ")}. Voir data_status ou scripts/sync.mjs.` };
  }
  return { id };
}

function packTemplate(versionId, versionJson) {
  if (versionJson?.data_pack_version !== undefined) {
    return {
      pack_mcmeta: {
        pack: {
          min_format: versionJson.data_pack_version,
          max_format: versionJson.data_pack_version,
          description: `Pack Minecraft ${versionId}`,
        },
      },
      note: "Depuis 25w31a (cycle 1.21.9) : min_format/max_format remplacent pack_format.",
    };
  }
  const pf = versionJson?.pack_format;
  if (pf) {
    return {
      pack_mcmeta: {
        pack: {
          pack_format: pf.data,
          description: `Pack Minecraft ${versionId}`,
        },
      },
      note: "Jusqu'à la 1.21.8 inclus : pack_format (data et resource peuvent différer).",
    };
  }
  const row = [...packFormats.packFormats].reverse().find((r) => compareVersions(versionId, r.version) >= 0);
  if (row?.data !== undefined) {
    return {
      pack_mcmeta: { pack: { pack_format: row.data, description: `Pack Minecraft ${versionId}` } },
      note: "Valeur issue de la table auto-générée knowledge/pack-formats.json (scripts/sync.mjs).",
    };
  }
  return null;
}

export const toolDefinitions = [
  {
    name: "list_versions",
    description: "Liste les versions de Minecraft Java Edition bundlées dans ce serveur (id, type, date, contenu disponible), la dernière release connue du jeu et la fraîcheur du cache.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "get_version_info",
    description: "Métadonnées officielles d'une version (data_version, protocol_version), formats de pack et gabarit pack.mcmeta recommandé.",
    inputSchema: {
      type: "object",
      properties: { version: VERSION_ARG },
      required: ["version"],
      additionalProperties: false,
    },
  },
  {
    name: "list_commands",
    description: "Liste toutes les commandes d'une version : nom, niveau de permission, exécutable, présence de sous-commandes. Filtre optionnel par sous-chaîne.",
    inputSchema: {
      type: "object",
      properties: { version: VERSION_ARG, filter: { type: "string", description: "Sous-chaîne de filtrage sur le nom." } },
      required: ["version"],
      additionalProperties: false,
    },
  },
  {
    name: "get_command_details",
    description: "Sous-arbre complet d'une commande + lignes d'usage générées (style /help), plafonnées à 100 lignes.",
    inputSchema: {
      type: "object",
      properties: { version: VERSION_ARG, command: { type: "string", description: "Nom de la commande, ex. \"execute\"." } },
      required: ["version", "command"],
      additionalProperties: false,
    },
  },
  {
    name: "get_gamerules",
    description: "Toutes les gamerules d'une version : nom (snake_case >= 1.21.11, camelCase avant), catégorie, valeur par défaut, description.",
    inputSchema: {
      type: "object",
      properties: { version: VERSION_ARG },
      required: ["version"],
      additionalProperties: false,
    },
  },
  {
    name: "get_registry",
    description: "Sans `registry` : liste des registres et leur nombre d'entrées. Avec `registry` : entrées filtrées, plafonnées à 500 avec le total réel.",
    inputSchema: {
      type: "object",
      properties: {
        version: VERSION_ARG,
        registry: { type: "string", description: "Nom du registre, ex. \"item\", \"block\", \"gamerule\"." },
        filter: { type: "string" },
        limit: { type: "integer", description: "Nombre max d'entrées renvoyées (défaut 500, max 500)." },
      },
      required: ["version"],
      additionalProperties: false,
    },
  },
  {
    name: "diff_versions",
    description: "Commandes et registres ajoutés/supprimés entre deux versions ; signale le renommage des gamerules au passage de la 1.21.11.",
    inputSchema: {
      type: "object",
      properties: {
        from: { type: "string" },
        to: { type: "string" },
        registries: { type: "array", items: { type: "string" }, description: "Registres à comparer (tous par défaut)." },
      },
      required: ["from", "to"],
      additionalProperties: false,
    },
  },
  {
    name: "search_knowledge",
    description: "Recherche dans la base de connaissances curatée (datapacks, resource packs, concepts vanilla). Filtre optionnel par catégorie et par version.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        category: { type: "string", enum: ["datapack", "resourcepack", "concept"] },
        version: { type: "string", description: "Exclut les notions non disponibles dans cette version." },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "get_knowledge",
    description: "Entrée complète de la base de connaissances : détails markdown, exemples, versions, notions liées, références.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string", description: "Identifiant de la notion, ex. \"datapack.function\"." } },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "list_knowledge",
    description: "Sommaire des notions de la base de connaissances, groupées par catégorie.",
    inputSchema: {
      type: "object",
      properties: { category: { type: "string", enum: ["datapack", "resourcepack", "concept"] } },
      additionalProperties: false,
    },
  },
  {
    name: "data_status",
    description: "Couverture des données (versions bundlées), âge du sync, prochaine étape si une version manque.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
];

export async function callTool(name, args) {
  switch (name) {
    case "list_versions": {
      const ids = store.listVersionIds();
      return ok({
        versions: ids.map((id) => {
          const info = store.getVersionInfo(id);
          return {
            id,
            type: info.meta?.type,
            release_time: info.meta?.release_time,
            hasCommands: Boolean(info.meta && store.getCommandTree(id)),
            hasRegistries: Boolean(store.getRegistries(id)),
          };
        }),
        latestBundledRelease: store.getLatestReleaseId(),
        latestKnownRelease: store.getDataStatus().latestKnownRelease,
      });
    }
    case "get_version_info": {
      const v = requireVersion(args);
      if (v.error) return businessError(v.error);
      const info = store.getVersionInfo(v.id);
      return ok({
        id: v.id,
        ...info.version,
        meta: info.meta,
        recommendedPackMcmeta: packTemplate(v.id, info.version),
      });
    }
    case "list_commands": {
      const v = requireVersion(args);
      if (v.error) return businessError(v.error);
      return ok({ version: v.id, total: store.listCommands(v.id, args.filter)?.length ?? 0, commands: store.listCommands(v.id, args.filter) });
    }
    case "get_command_details": {
      const v = requireVersion(args);
      if (v.error) return businessError(v.error);
      const details = store.getCommandDetails(v.id, args.command);
      if (!details) {
        return businessError(`Commande inconnue "${args.command}" en ${v.id}. Essayez list_commands(version="${v.id}").`);
      }
      return ok(details);
    }
    case "get_gamerules": {
      const v = requireVersion(args);
      if (v.error) return businessError(v.error);
      return ok({ version: v.id, ...store.getGamerules(v.id) });
    }
    case "get_registry": {
      const v = requireVersion(args);
      if (v.error) return businessError(v.error);
      if (!args.registry) {
        return ok({ version: v.id, registries: store.getRegistries(v.id) });
      }
      const reg = store.getRegistry(v.id, args.registry, args.filter, args.limit);
      if (!reg) {
        return businessError(`Registre inconnu "${args.registry}" en ${v.id}. Registres disponibles : ${Object.keys(store.getRegistries(v.id) || {}).join(", ")}.`);
      }
      return ok({ version: v.id, ...reg });
    }
    case "diff_versions": {
      const from = store.resolveVersionId(args.from);
      const to = store.resolveVersionId(args.to);
      if (!from) return businessError(`Version "from" inconnue : ${args.from}.`);
      if (!to) return businessError(`Version "to" inconnue : ${args.to}.`);
      return ok(store.diffVersions(from, to, args.registries));
    }
    case "search_knowledge": {
      return ok({ query: args.query, results: knowledge.searchKnowledge(args.query, args.category, args.version) });
    }
    case "get_knowledge": {
      const entry = knowledge.getKnowledge(args.id);
      if (!entry) return businessError(`Notion inconnue "${args.id}". Essayez list_knowledge ou search_knowledge.`);
      return ok(entry);
    }
    case "list_knowledge": {
      return ok(knowledge.listKnowledge(args.category));
    }
    case "data_status": {
      return ok(store.getDataStatus());
    }
    default:
      return businessError(`Tool inconnu : ${name}`);
  }
}
