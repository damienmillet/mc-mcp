# Cahier des charges — Serveur MCP « Minecraft Vanilla Knowledge »

**Document à fournir à Mistral Code comme brief de développement.**
Projet : serveur MCP HTTP hébergé sur Vercel (Next.js) qui met à disposition d'un LLM des connaissances exactes et versionnées sur Minecraft **Java Edition** : commandes, registres, notions de personnalisation vanilla (datapacks, resource packs, composants, NBT...).

---

## 1. Contexte et objectifs

Un LLM généraliste ne connaît pas avec fiabilité les subtilités et les changements de versions de Minecraft. Ce serveur MCP comble ce manque en exposant des **données officielles Mojang par version** et des **notions curatées versionnées**.

Objectifs :

1. Fournir l'arbre complet des commandes (arguments, parseurs, niveaux de permission) pour n'importe quelle version cible.
2. Fournir les registres du jeu par version (items, blocs, entités, enchantements, effets, particules, biomes, sons, types de dégâts, gamerules...).
3. Expliquer les notions de personnalisation **native/vanilla** : datapacks, resource packs, et concepts transversaux, avec leur version d'introduction et de fin.
4. Se mettre à jour **automatiquement à chaque nouvelle version** du jeu.
5. Fonctionner comme un service : HTTP, stateless, hébergé sur Vercel, consommable par n'importe quel client MCP (Claude Desktop, Cursor, Mistral...).

**Anti-objectifs explicites (hors périmètre)** :

- ❌ Bedrock Edition (noms de commandes/gamerules différents)
- ❌ Mods et chargeurs de mods (Forge, Fabric, NeoForge), API tierces (Spigot/Paper NMS...)
- ❌ « Bot IA » embarqué : le serveur expose des données et documents, il ne raisonne pas
- ❌ Données issues de wikis comme source de vérité pour les données de version ; les wikis ne servent que de références documentaires pour la base de connaissances curatée

---

## 2. Architecture générale

Application **Next.js (App Router)**, déployée sur **Vercel**. Le endpoint MCP est un route handler stateless.

```mermaid
flowchart TD
  client["Client MCP (Claude, Cursor, Mistral...)"] -->|"POST /api/mcp (JSON-RPC 2.0)"| vercel["Vercel : Next.js route handler"]
  vercel --> mcp["Gestionnaire MCP stateless (Streamable HTTP)"]
  mcp --> tools["Couche outils (11 tools)"]
  tools --> store["Store de données"]
  store --> vdata["Données par version bundlées (data/)"]
  tools --> kb["Base de connaissances curatée (knowledge/)"]
  sync["Script sync (local ou GitHub Actions)"] -->|"commit data/"| repo["Dépôt Git"]
  repo -->|"push : déploiement auto"| vercel
  sync -->|"jar Mojang + data generator"| mojang["Sources officielles Mojang"]
```

Points structurants :

- **Transport MCP** : Streamable HTTP (JSON-RPC 2.0) **sans état**. Pas de sessions, pas de SSE. Un POST = une requête JSON-RPC, une réponse JSON. `GET /api/mcp` renvoie 405. C'est le mode recommandé pour le serverless.
- **Système de fichiers Vercel en lecture seule** : les données de version doivent être **bundlées avec le déploiement** (imports statiques générés, pas de `fs` dynamique). La mise à jour passe donc par un commit Git (voir §7).
- **Zéro dépendance côté runtime MCP** : le protocole JSON-RPC est implémenté à la main (pas besoin du SDK `@modelcontextprotocol/sdk`, qui est conçu pour des serveurs Node à sessions). Dépendances limitées à `next`, `react`, `react-dom` (+ éventuellement types). Aucune dépendance de données tierce.
- Le route handler (`app/api/mcp/route.js`) doit rester **fin** : la logique métier vit dans des modules purs (`src/`), testables sans Next (les route handlers Next sont de simples fonctions `Request -> Response`, testables avec Node 22 directement).

### Arborescence cible

```
mc-vanilla-knowledge/
├── app/
│   ├── layout.js
│   ├── page.js                  # landing : endpoint, outils, couverture de données
│   └── api/
│       ├── mcp/route.js         # endpoint MCP (POST, optionnellement protégé)
│       └── health/route.js      # statut JSON
├── src/
│   ├── mcp.js                   # protocole : initialize, ping, tools/list, tools/call
│   ├── tools.js                 # définitions + handlers des 11 tools
│   ├── store.js                 # accès aux données de version (les 2 formats)
│   ├── knowledge.js             # chargement + recherche dans la KB
│   └── versionutil.js           # comparaison/résolution de versions (1.21.11 < 26.1 !)
├── data/
│   ├── index.js                 # GÉNÉRÉ : imports statiques de toutes les versions
│   └── versions/<id>/           # commands.json, registries.json, version.json, meta.json
├── knowledge/
│   ├── datapacks.json           # notions curatées (catégorie datapack)
│   ├── resourcepacks.json       # notions curatées (catégorie resourcepack)
│   ├── concepts.json            # notions transversales
│   ├── gamerules.json           # gamerules 26.3 + correspondance anciens noms camelCase
│   └── pack-formats.json        # table pack_format curatée (≤ 1.21.8)
├── scripts/
│   └── sync.mjs                 # synchronisation des versions (2 modes)
├── .github/workflows/
│   └── sync-data.yml            # cron quotidien : sync + commit + push
├── test/
│   └── run-tests.mjs           # tests end-to-end du handler MCP sans Next
├── package.json
└── README.md
```

---

## 3. Exigences du protocole MCP

Le handler POST `/api/mcp` doit implémenter :

| Méthode JSON-RPC | Comportement |
|---|---|
| `initialize` | Réponse `protocolVersion` (renvoyer la version demandée par le client si supportée, sinon la plus récente supportée, ex. `2025-06-18`), `capabilities: { tools: { listChanged: false } }`, `serverInfo: { name, version }` |
| `notifications/initialized` (notification) | 202 Accepted, pas de corps |
| `ping` | `{}` |
| `tools/list` | Les 11 définitions d'outils (name, description, inputSchema JSON Schema) |
| `tools/call` | Exécution ; réponse `content: [{ type: "text", text: <JSON stringifié> }]`, `isError: true` en cas d'erreur métier |
| `resources/list`, `prompts/list` | Listes vides (compatibilité clients) |
| Autres méthodes | Erreur `-32601 method not found` |

Règles supplémentaires :

- `Content-Type: application/json` ; erreurs JSON-RPC standards : `-32700` (parse), `-32600` (requête invalide), `-32602` (paramètres invalides).
- Notifications (pas d'`id`) : toujours 202 sans corps.
- Support des batchs (tableau) : traiter chaque élément, renvoyer un tableau de réponses (ou 202 si que des notifications).
- **Authentification optionnelle** : variable d'env `MCP_TOKEN`. Si définie, exiger `Authorization: Bearer <token>` ou `?token=` en query param ; sinon 401. Si non définie, endpoint public (documenté dans le README avec recommandation de la définir en production).
- Pas de CORS ouvert par défaut (les clients MCP appelent côté client, pas navigateur).

---

## 4. Sources de données (100 % officielles)

### 4.1 Source primaire : le data generator Mojang

Le jar officiel du serveur contient un générateur de données (depuis la 1.13) qui exporte les définitions exactes du jeu ([wiki.vg](https://wiki.vg/Data_Generators), [Minecraft Wiki](https://minecraft.wiki/w/Tutorial:Running_the_data_generator)) :

```bash
# Versions modernes (bundled jar, depuis ~21w39a) :
java -DbundlerMainClass=net.minecraft.data.Main -jar server.jar --reports --output <dossier>

# Versions anciennes (avant 21w39a) :
java -cp server.jar net.minecraft.data.Main --server --reports --output <dossier>
```

Rapports utiles dans `generated/reports/` :

- **`commands.json`** : arbre Brigadier complet de toutes les commandes. Nœuds `literal` / `argument`, champs `executable`, `parser`, et `permission` (niveau 0 à 4) dans les versions récentes.
- **`registries.json`** : tous les registres, format `{"minecraft:item": {"entries": {"minecraft:acacia_boat": {"protocol_id": 0}, ...}, "default": ...}}`. Contient le registre `minecraft:gamerule` **à partir de la 1.21.11 uniquement**.
- `blocks.json`, `items.json` (optionnels, volumineux : ne pas bundler par défaut).

Chaîne de téléchargement (JSON officiel Mojang, aucune source tierce) :

1. Manifest : `https://piston-meta.mojang.com/mc/game/version_manifest_v2.json` (liste des releases et snapshots, `id`, `type`, `releaseTime`, URL du `version.json`).
2. `version.json` de la version cible : `downloads.server.url` (jar serveur) + `javaVersion`.
3. Télécharger le jar, exécuter le data generator (nécessite un JDK compatible : Java 17+ pour 1.18, Java 21+ pour 1.20.5+ ; les 26.x peuvent exiger un JDK plus récent : gérer l'échec avec un message d'erreur clair).

### 4.2 Source de secours (sans Java) : miroir versionné mcmeta

Le dépôt [misode/mcmeta](https://github.com/misode/mcmeta) publie, un commit/tag par version, les rapports **générés par le data generator officiel** (donc données officielles, juste mises à disposition). Tags : `<version>-summary` (ex. `26.3-summary`, `1.21.4-summary`).

Fichiers par tag (URLs `https://raw.githubusercontent.com/misode/mcmeta/refs/tags/<version>-summary/...`) :

- `commands/data.min.json` (26.3 : ~185 Ko) ; dans les anciens tags, l'arbre peut être à la racine (`commands.json`) : **prévoir les deux chemins**.
- `registries/data.min.json` (26.3 : ~885 Ko) — **format condensé** : `{"<registre>": ["id1", "id2", ...]}` (noms sans préfixe `minecraft:`, sans `protocol_id`). Le store doit normaliser les deux formats (voir §5).
- `version.json` : métadonnées officielles de la version. Exemple réel pour la 26.3 :

```json
{
  "id": "26.3", "name": "26.3", "type": "release", "stable": true,
  "data_version": 5023, "protocol_version": 777,
  "data_pack_version": 121, "data_pack_version_minor": 0,
  "resource_pack_version": 97, "resource_pack_version_minor": 1,
  "build_time": "2026-09-15T11:20:48+00:00",
  "release_time": "2026-09-15T11:23:02+00:00", "sha1": "96c00d..."
}
```

### 4.3 Stratégie de bundling

- Bundler par défaut : **la dernière release + 2 ou 3 versions populaires** (ex. 26.3, 1.21.4, 1.20.1), soit ~1 Mo par version (formats minifiés), très en dessous des limites Vercel (250 Mo par fonction serverless).
- Les autres versions peuvent être ajoutées à la demande via le script sync.
- Le script sync écrit à la fois les `.json` (source de vérité) et génère `data/index.js` qui importe **statiquement** chaque version (obligatoire pour le bundling Vercel, voir §6.3).
- `meta.json` par version : `{ id, type (release/snapshot), release_time, source ("jar"|"mcmeta"), synced_at }`.

### 4.4 Normalisation obligatoire des schémas

Le store doit gérer les variations suivantes (constatées sur données réelles) :

| Aspect | Rapport jar (brut) | mcmeta (condensé) | Normalisation |
|---|---|---|---|
| Noms de commandes | `minecraft:advancement` (≤ 1.21.x) | `advancement` (sans préfixe) | Toujours renvoyer sans préfixe, matcher avec/sans |
| Parseurs | `minecraft:entity` (récent), `entity` (ancien) | idem | Afficher tel quel |
| `permission` | Présent sur les versions récentes uniquement | idem | `null` si absent (ne pas inventer) |
| Registres | `{"minecraft:item": {"entries": {"minecraft:x": {"protocol_id": 0}}}}` | `{"item": ["x", ...]}` | Uniformiser en `{ name, entries: [{id, protocol_id?}], hasProtocolId }` |
| Gamerules | Registre présent seulement ≥ 1.21.11 (snake_case) | idem | Avant 1.21.11 : fallback curaté `knowledge/gamerules.json` (59 règles 26.3, avec correspondance anciens noms camelCase) |

---

## 5. Outils MCP exposés (11 tools)

Descriptions données à titre contractuel ; le texte exact peut être affiné mais le périmètre est fixé.

| # | Tool | Paramètres | Sortie (résumé) |
|---|---|---|---|
| 1 | `list_versions` | — | Versions disponibles (id, type, date, contenu disponible), dernière release connue, fraîcheur du cache |
| 2 | `get_version_info` | `version` (ex. "latest", "1.21.4", "26.3") | Métadonnées officielles (data_version, protocol_version), formats de pack, gabarit `pack.mcmeta` recommandé pour cette version (voir §6.2) |
| 3 | `list_commands` | `version`, `filter?` (sous-chaîne) | Toutes les commandes : nom, niveau de permission, exécutable, présence d'alias |
| 4 | `get_command_details` | `version`, `command` | Sous-arbre complet de la commande + lignes d'usage générées (style `/help` : littéraux, `<arguments>`, `(a\|b)`), plafonnées (ex. 100 lignes, profondeur 12) |
| 5 | `get_gamerules` | `version` | Toutes les règles : nom (snake_case ≥ 1.21.11, camelCase avant), catégorie, valeur par défaut, description, ancien/nouveau nom selon la version |
| 6 | `get_registry` | `version`, `registry?`, `filter?`, `limit?` | Sans `registry` : liste des registres + nombre d'entrées. Avec : entrées filtrées, plafonnées à 500 + total (les registres atteignent ~1600 items) |
| 7 | `diff_versions` | `from`, `to`, `registries?` | Commandes et registres ajoutés/supprimés entre deux versions (ex. passer de 1.20.1 à 26.3) ; signale le renommage des gamerules au passage de la 1.21.11 |
| 8 | `search_knowledge` | `query`, `category?`, `version?` | Notions curatées correspondantes (id, titre, catégorie, résumé, depuis/jusque) ; le filtre `version` exclut les notions non disponibles dans cette version |
| 9 | `get_knowledge` | `id` | Entrée complète : détails markdown, exemples, versions, notions liées, références |
| 10 | `list_knowledge` | `category?` | Sommaire des notions par catégorie |
| 11 | `data_status` | — | Couverture de données (versions bundlées), âge du sync, prochaine étape si une version manque |

Contraintes transversales :

- Résolution de `version` : `latest` = release la plus récente en cache ; accepter `1.21` (résout vers la 1.21.x installée la plus récente), `1.21.4`, `26.3`. **Attention** : l'ordre des versions doit être correct avec le nouveau versionnage annuel (`1.21.11 < 26.1 < 26.2 < 26.3`) : implémenter une comparaison numérique par composantes (26.x > 1.x).
- Toutes les sorties sont renvoyées en JSON stringifié (content text). Les sorties volumineuses sont tronquées avec un champ explicite (`truncated: true`, `total`, `returned`).
- Erreurs métier : version inconnue, registre inconnu, commande inconnue : `isError: true` avec un message actionnable (suggérer `data_status` ou le script sync).

---

## 6. Base de connaissances curatée

### 6.1 Schéma des entrées (fichiers `knowledge/*.json`)

```json
{
  "id": "datapack.function",
  "title": "Fonctions (mcfunction)",
  "category": "datapack",
  "since": "1.13",
  "until": null,
  "summary": "Fichiers .mcfunction contenant une commande par ligne, exécutés via /function ou les tags #minecraft:tick / #minecraft:load.",
  "keywords": ["mcfunction", "macro", "return", "function tag"],
  "details": "Markdown : structure, règles, exemples JSON/mcfunction, pièges courants...",
  "related": ["datapack.advancement", "concept.scoreboard"],
  "refs": ["https://minecraft.wiki/w/Function_(Java_Edition)"]
}
```

- `search_knowledge` : score par correspondance de tokens dans `id`, `title`, `summary`, `keywords` (insensible à la casse, préfixe/égalité valorisés).
- Le filtre par version exige une comparaison de versions fiable (voir §5).

### 6.2 Notions de version à intégrer dans le contenu

Faits de version **vérifiés** à respecter dans la KB et les tools :

- **Versionnage** : la 1.21.11 (9 déc. 2025, « Mounts of Mayhem ») est la dernière 1.21.x ; ensuite versions annuelles 26.1 (mars 2026, « Tiny Takeover ») → 26.2 (juin 2026, « Chaos Cubed ») → 26.3 (15 sept. 2026, « Wilderness Bound »).
- **pack.mcmeta** : champ `pack_format` jusqu'à la 1.21.8 inclus (dernières valeurs : datapack 81, resource pack 64) ; depuis la snapshot 25w31a (cycle 1.21.9), remplacé par `min_format`/`max_format` (un pack 26.3 utilise `min_format: 121` en data, `97` en resources) ; `supported_formats` et `overlays` existent depuis la 1.20.2 ([Minecraft Wiki](https://minecraft.wiki/w/Pack_format)).
- **Gamerules** : renommés en snake_case à la 1.21.11 (ex. `keepInventory` → `keep_inventory`, `doDaylightCycle` → `advance_time`, `doFireTick` → `fire_spread_radius_around_player` ; certains avec valeur inversée : `disableRaids` → `raids`). Les anciens noms camelCase produisent une erreur. 59 règles en 26.3 (fichier curaté fourni).
- **Niveaux de permission** : 0 = tous, 1 = modérateur (aucune commande vanilla), 2 = opérateur (la plupart), 3 = gestion joueurs (`/ban`, `/op`...), 4 = propriétaire (`/stop`, `/publish`...).

### 6.3 Catalogue initial (~40 notions à rédiger)

**Catégorie `datapack`**

| id | Notion | Depuis |
|---|---|---|
| `datapack` | Structure, activation (`/datapack`, `/reload`), packs vanilla | 1.13 |
| `pack_mcmeta` | pack_format / min_format / max_format, overlays, features, filter | 1.13 (évolutions 1.20.2, 1.21.9) |
| `function` | mcfunction, macros `$()` | 1.13 (macros 1.20.2) |
| `function_tags` | `#minecraft:tick`, `#minecraft:load` | 1.13 |
| `return_value` | `/return`, valeurs de fonction, `function` condition | 1.20 |
| `advancement` | JSON, critères/triggers, récompenses, display | 1.12 |
| `loot_table` | Pools, entrées, conditions, fonctions, contextes (entity/block/chest/fishing), refs vanilla | 1.16 (refonte) |
| `predicate` | Conditions réutilisables | 1.15 |
| `item_modifier` | Fonctions de loot appliquées via `/item modify` | 1.17 |
| `recipe` | Types (crafting shaped/shapeless, furnace, blasting, smoking, campfire, stonecutting, smithing), déverrouillage par advancement | 1.12/1.13 |
| `tags` | Tags block/item/entity_type/fluid/game_event/function + registres dynamiques (damage_type, enchantment...) | 1.13+ |
| `dimension` | Dimensions et dimension_type personnalisés | 1.16.2 |
| `worldgen` | biome, configured/placed features, structures, structure_set, noise_settings, density_function, template_pool, processor_list, presets | 1.16.2 |
| `damage_type` | Types de dégâts data-driven, messages de mort, scaling, tags | 1.19.4 |
| `enchantment_datapack` | Enchantements redéfinis en JSON | 1.21 |
| `custom_registries` | Contenus data-driven : trims (1.19.4), peintures (1.21), jukebox_song (1.21), motifs de bannière, variantes de wolves (1.20.5), cats/cows (1.21.5)... | 1.19+ |
| `feature_flags` | Drapeaux de fonctionnalités expérimentales dans pack.mcmeta | 1.20 |
| `trial_spawner_vault` | Configuration NBT des spawners d'essai et coffres-forts (pas datapack) | 1.21 |
| `pack_overlay` | Sous-packs multi-versions dans un même pack | 1.20.2 |

**Catégorie `resourcepack`**

| id | Notion | Depuis |
|---|---|---|
| `resourcepack` | Structure assets/, activation, resource pack serveur | ancien (refonte 1.13) |
| `model` | Modèles blocs/items, elements, display, GUI light, overrides | 1.8/1.13 |
| `item_model_definition` | `assets/<ns>/items/` : range_dispatch, conditions, composant `item_model` | 1.21.4 |
| `equipment_assets` | `assets/<ns>/equipment/` : couches humanoid/humanoid_leggings | 1.21.2 |
| `atlas` | Atlas JSON, sprite sources, 9-slice | 1.19.3 |
| `sounds` | sounds.json, événements sonores, sous-titres, streaming | 1.13 |
| `lang` | Fichiers de langue, clés, traduction dans les composants de chat | 1.13 |
| `font` | Providers bitmap, ttf, space, reference, unihex | 1.16.2 (unihex 1.21.5) |
| `texture_animation` | .mcmeta d'animation, frametime, interpolate | toujours |
| `shaders` | Post-effect chains, core shaders | 1.17+ |
| `gui` | Sprites GUI, découpe 9-slice | 1.20.2 |

**Catégorie `concept` (transversal)**

| id | Notion | Depuis |
|---|---|---|
| `item_components` | Composants d'item (remplacent les tags NBT), ~100 composants, `custom_data`, `custom_model_data`, `item_name`... | 1.20.5 |
| `chat_components` | Format JSON de texte : translate, hover/click events, score, nbt | 1.13+ |
| `selectors` | @s @p @a @r @e @n, arguments de sélection | @n : 1.21.2 |
| `execute_subcommands` | as/at/in/positioned/rotated/facing/anchored/align/on/store, if/unless (loaded...) | on : 1.19.4 |
| `nbt_snbt` | Syntaxe NBT/SNBT : types suffixés (b, s, L, f, d), tableaux, chemins NBT | toujours |
| `data_storage` | `/data`, command storage par monde | 1.13/1.14 |
| `scoreboard` | Objectifs, critères, display slots, teams | 1.13+ |
| `permission_levels` | Niveaux 0 à 4, signification exacte | — |
| `tick_time` | Ticks (20/s), `/tick` (freeze/rate/sprint), `/schedule` | /tick : 1.20.3 |
| `bossbar` | Barres de boss via commande | 1.13 |
| `recent_changes` | Récapitulatif des changements récents (26.1 → 26.3 : /swing, /unpublish, /posteffect, /compute, refonte de /time, gamerules snake_case) | 26.x |

**Rédaction** : chaque entrée contient un résumé (1 à 2 phrases), des détails markdown (100 à 300 mots), au moins un exemple de fichier JSON ou de commande quand pertinent, les notions liées et des liens de référence (Minecraft Wiki). Contenu en français, termes techniques en anglais.

**Règle de fraîcheur** : la KB est versionnée dans le dépôt ; à chaque nouvelle version du jeu, une étape du process (voir §7) doit vérifier les changements de commandes/gamerules/formats (`diff_versions` sert aussi à ça) et mettre à jour la KB si nécessaire.

---

## 7. Mise à jour automatique

```mermaid
flowchart TD
  cron["GitHub Actions : cron quotidien"] --> sync["node scripts/sync.mjs --latest"]
  sync --> manifest["Fetch manifest Mojang (piston-meta v2)"]
  manifest --> new{"Nouvelle release ?"}
  new -->|"oui"| gen["Téléchargement jar + data generator (Java) ou fallback mcmeta"]
  new -->|"non"| end1["Fin (rien à faire)"]
  gen --> norm["Normalisation + génération data/index.js + data/manifest-cache.json"]
  norm --> commit["Commit des fichiers data/ + knowledge/ si besoin"]
  commit --> push["Push sur main"]
  push --> vercel["Vercel : déploiement automatique"]
```

Exigences pour `scripts/sync.mjs` :

- CLI : `node scripts/sync.mjs` (dernière release), `node scripts/sync.mjs <version> [<version>...]`, `--snapshot` (dernier snapshot), `--source=jar|mcmeta` (auto par défaut : jar si `java` disponible, sinon mcmeta), `--prune`, `--check` (liste les versions manquantes sans rien écrire).
- Écrit `data/versions/<id>/` (commands, registries, version, meta) puis **régénère `data/index.js`** (imports statiques) et `data/manifest-cache.json` (liste condensée des versions connues : permet à `data_status` de dire si le jeu a une release plus récente que le cache, même si le serveur ne peut pas télécharger lui-même).
- Régénère automatiquement les tables dérivées du jeu dans `knowledge/` : `gamerules.json` (liste des noms depuis le registre `game_rule` de la dernière version bundlée, métadonnées curatées fusionnées) et `pack-formats.json` (depuis le `pack.mcmeta` vanilla extrait du jar, ou `version.json` pour l'ancien schéma `pack_format`). Les fiches rédactionnelles (`concepts/datapacks/resourcepacks.json`) restent curatées à la main et ne sont jamais modifiées automatiquement.
- Workflow GitHub Actions (`.github/workflows/sync-data.yml`) : `schedule: cron "0 6 * * *"`, runner `ubuntu-latest`, `setup-java` (temurin 21 minimum), exécuter le sync, committer avec `[skip ci]` si rien à faire, pusher. Vercel redéploie automatiquement sur push.

---

## 8. Exigences non fonctionnelles

- **Performance** : réponse p95 < 500 ms (serverless chaud). Les fichiers JSON par version sont chargés paresibusement (import statique mais accès par table). Pas de calcul lourd au runtime.
- **Taille des réponses MCP** : plafonner chaque sortie (registres : 500 entrées max + `total` ; usages de commandes : 100 lignes). Les réponses sont du texte JSON : éviter de renvoyer des arbres bruts de plusieurs Mo.
- **Sécurité** : `MCP_TOKEN` en variable d'env Vercel (jamais dans le repo) ; `GET /api/mcp` → 405 ; validation stricte des entrées (types JSON Schema des tools) ; pas d'exécution de commandes arbitraires, aucune écriture disque au runtime.
- **Observabilité** : `/api/health` renvoie `{ ok, versions, latest }` ; page d'accueil qui documente l'endpoint, les outils et la couverture de données.
- **Tests** : `test/run-tests.mjs` exécute le handler MCP (`POST(request)` du route handler) sur un port local **ou en appelant directement les fonctions** : initialize, tools/list, tous les tools sur des données de test, cas d'erreur (version inconnue, token manquant, batch, notification). Script `npm test`. Les tests ne dépendent pas de Next.
- **Documentation** : README en français : installation (`npm i`, `npm run dev`), déploiement Vercel (variables d'env, domaine), configuration du client MCP (URL `https://<domaine>/api/mcp`, en-tête `Authorization`), usage du sync, ajout de notions à la KB.

---

## 9. Jalons de réalisation

| Jalon | Contenu | Critère de sortie |
|---|---|---|
| M1 | Scaffold Next.js + endpoint `/api/mcp` (initialize, ping, tools/list) + tests | Un client MCP standard s'initialise contre le serveur local |
| M2 | Store de données + normalisation + tools 1 à 7 + données réelles pour 2 ou 3 versions | `get_command_details` sur 26.3 et 1.20.1 renvoie des usages corrects |
| M3 | KB curatée (les ~40 entrées) + tools 8 à 10 + gamerules pack_format curatés | `search_knowledge("macro")` renvoie `datapack.function`, filtrable par version |
| M4 | `sync.mjs` (2 modes) + workflow GitHub Actions + data_status | Sync d'une nouvelle version puis déploiement Vercel OK |
| M5 | Durcissement : auth, plafonds, health, landing page, README complet | Critères d'acceptation §10 tous verts |

## 10. Critères d'acceptation

1. `POST /api/mcp` avec `initialize` puis `tools/list` renvoie les 11 tools avec leurs schémas.
2. `list_versions` affiche les versions bundlées et la dernière release connue ; `data_status` indique la fraîcheur.
3. `get_version_info("26.3")` renvoie data_version 5023, protocol 777, et le gabarit pack.mcmeta avec `min_format: 121` (data) et `97` (resources) ; pour `1.20.1` le gabarit utilise `pack_format: 15`.
4. `get_command_details("1.20.1", "execute")` produit des lignes d'usage fidèles au jeu ; la 26.3 inclut les nouvelles commandes (`/swing`, `/posteffect`, `/compute`...).
5. `get_gamerules("26.3")` renvoie les 59 règles snake_case ; `get_gamerules("1.20.1")` les renvoie en camelCase via le fallback curaté.
6. `get_registry("26.3", "item")` renvoie les items filtrés/plafonnés avec le total réel.
7. `diff_versions("1.20.1", "26.3")` liste les commandes ajoutées/supprimées et signale le renommage des gamerules.
8. `search_knowledge` + `get_knowledge` couvrent les notions des trois catégories, avec filtre par version fonctionnel (une notion 1.21.4 n'apparaît pas pour la 1.20.1).
9. Avec `MCP_TOKEN` défini, toute requête sans token renvoie 401 ; avec token, tout fonctionne.
10. Le workflow CI sync une nouvelle version (ou une version ajoutée à la main) et Vercel redéploie sans intervention manuelle.
11. `npm test` passe sans réseau (données de test incluses) ; tests end-to-end du flux JSON-RPC.

## 11. Références utiles pour l'implémentation

- Data generators (invocations exactes, rapport commandes) : [wiki.vg](https://wiki.vg/Data_Generators) et [Minecraft Wiki : Running the data generator](https://minecraft.wiki/w/Tutorial:Running_the_data_generator)
- Historique versionné des rapports officiels (fallback sans Java) : [misode/mcmeta](https://github.com/misode/mcmeta)
- pack.mcmeta et formats (pack_format → min_format/max_format) : [Minecraft Wiki : Pack.mcmeta](https://minecraft.wiki/w/Pack.mcmeta), [Pack format](https://minecraft.wiki/w/Pack_format)
- Manifest Mojang : `https://piston-meta.mojang.com/mc/game/version_manifest_v2.json`
- Spécification MCP (transport Streamable HTTP, sans état) : [modelcontextprotocol.io](https://modelcontextprotocol.io/docs/concepts/transports)
- Données réelles de 26.3 déjà récupérées lors de l'étude (arbre des commandes 185 Ko, registres 885 Ko, version.json) : disponibles pour amorcer le dépôt.