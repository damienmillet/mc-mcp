# mc-mcp — Minecraft Vanilla Knowledge (serveur MCP)

Serveur MCP HTTP **stateless** (Streamable HTTP, JSON-RPC 2.0) hébergé sur Vercel (Next.js App Router) qui expose à un LLM les connaissances officielles et versionnées de **Minecraft Java Edition** : arbre des commandes, registres du jeu, gamerules, et base de connaissances curatée sur la personnalisation vanilla (datapacks, resource packs, composants, NBT...).

Le protocole JSON-RPC est implémenté à la main (`src/mcp.js`) : **aucune dépendance MCP côté runtime** (uniquement `next`, `react`, `react-dom`). Voir le brief complet dans [docs/cahier-des-charges.md](docs/cahier-des-charges.md).

## Démarrage local

```sh
npm install
npm run dev
```

- Endpoint MCP : `http://localhost:3000/api/mcp` (POST uniquement ; GET renvoie 405)
- Santé : `http://localhost:3000/api/health`
- Client de test manuel : `npm run test:client -- http://localhost:3000`

## Tests

```sh
npm test
```

`test/run-tests.mjs` exerce le handler MCP directement (sans Next, sans réseau) : protocole (initialize, ping, tools/list, batch, notifications, erreurs JSON-RPC), les 11 tools, et l'authentification.

## Configuration d'un client MCP

- **URL** : `https://<domaine>/api/mcp`
- **Transport** : Streamable HTTP, stateless (un POST = une requête JSON-RPC)
- **Auth** : si la variable d'environnement `MCP_TOKEN` est définie sur Vercel, envoyer `Authorization: Bearer <token>` (ou `?token=<token>`) ; sinon l'endpoint est public. Ne jamais commiter le token.

## Les 11 outils

| Tool | Rôle |
|---|---|
| `list_versions` | Versions bundlées + dernière release connue |
| `get_version_info` | Métadonnées officielles + gabarit `pack.mcmeta` |
| `list_commands` | Commandes d'une version (permission, filtre) |
| `get_command_details` | Sous-arbre + lignes d'usage d'une commande |
| `get_gamerules` | Gamerules (snake_case ≥ 1.21.11, camelCase avant) |
| `get_registry` | Registres du jeu (items, blocs, entités...) |
| `diff_versions` | Ajouts/suppressions entre deux versions |
| `search_knowledge` | Recherche dans la base de connaissances curatée |
| `get_knowledge` | Entrée complète d'une notion |
| `list_knowledge` | Sommaire par catégorie |
| `data_status` | Couverture des données et fraîcheur du sync |

## Mise à jour des données (sync)

Les données par version sont bundlées dans `data/versions/<id>/` (source de vérité) et importées statiquement via `data/index.js` (fichier **auto-généré**, régénéré par le script — ne pas l'éditer à la main).

```sh
node scripts/sync.mjs                  # dernière release du manifest Mojang
node scripts/sync.mjs 1.21.4 26.3       # versions ciblées
node scripts/sync.mjs --snapshot        # dernier snapshot
node scripts/sync.mjs --all-missing     # toutes les versions connues du manifest non encore bundlées
node scripts/sync.mjs --range=1.20,1.21.4   # toutes les versions entre deux bornes (incluses, ordre du manifest)
node scripts/sync.mjs --all-missing --release   # uniquement les releases stables manquantes (sans snapshots/pre-releases)
node scripts/sync.mjs --force 1.21.4    # re-télécharge une version déjà bundlée (mise à jour forcée)
node scripts/sync.mjs --remove=1.20.1,26.3  # supprime des versions bundlées
node scripts/sync.mjs --remove-all          # supprime toutes les versions bundlées
node scripts/sync.mjs --source=mcmeta   # force le miroir mcmeta (sans Java)
node scripts/sync.mjs --check           # liste les versions manquantes sans rien écrire
node scripts/sync.mjs --prune           # supprime les versions non demandées
node scripts/sync.mjs --search=1.21     # recherche les versions du manifest correspondant au motif (lecture seule)
```

Deux sources 100 % officielles : le **data generator du jar serveur Mojang** (préféré si `java` est disponible) ou le miroir versionné **[misode/mcmeta](https://github.com/misode/mcmeta)** (rapports générés par Mojang, tag `<version>-summary`). La CI (`.github/workflows/sync-data.yml`, cron quotidien) sync automatiquement et ouvre une pull request depuis la branche `chore/sync-data-auto` (le push direct sur `main` est bloqué par le ruleset `protect-main`) ; Vercel redéploie après le merge sur `main`. Le script régénère automatiquement les tables de `knowledge/` dérivées du jeu (`gamerules.json` depuis le registre `game_rule` de la dernière version bundlée, `pack-formats.json` depuis le `pack.mcmeta` du jar ou `version.json`) ; seules les fiches rédactionnelles (`concepts.json`, `datapacks.json`, `resourcepacks.json`) restent curatées à la main.

## Déploiement sur Vercel

1. Importer le dépôt sur Vercel (framework Next.js détecté automatiquement).
2. Définir la variable d'environnement `MCP_TOKEN` (recommandé en production).
3. Activer **Fluid compute** pour une exécution efficace.
4. Le déploiement se fait automatiquement à chaque push sur `main`.

## Ajouter une notion à la base de connaissances

Éditer `knowledge/datapacks.json`, `knowledge/resourcepacks.json` ou `knowledge/concepts.json` (schéma : `id`, `title`, `category`, `since`, `until`, `summary`, `keywords`, `details` en markdown, `related`, `refs`). Contenu en français, termes techniques en anglais. Ces fiches rédactionnelles sont curatées à la main et jamais modifiées automatiquement par le sync (qui ne régénère que `gamerules.json` et `pack-formats.json`).

## Hors périmètre

Bedrock Edition, mods/chargeurs (Forge, Fabric, NeoForge), API serveurs tierces (Spigot/Paper), et « bot IA » embarqué. Les wikis ne servent que de références documentaires pour la KB curatée, jamais de source de vérité pour les données de version.
