// Configuration ESLint partagée par les packages Node (bridge, shared).
// L'app Next.js (apps/web) a sa propre configuration basée sur eslint-config-next.
import js from "@eslint/js";
import globals from "globals";
import { builtinModules } from "node:module";
import tseslint from "typescript-eslint";

// ---------------------------------------------------------------------------------------------
// Règle de dépendance entre couches (ADR : docs/architecture.md).
//   domain ← application ← infrastructure / interface, jamais l'inverse.
// Les motifs sont des expressions régulières appliquées au spécificateur d'import tel qu'écrit
// (`ws`, `node:fs`, `../infrastructure/x`…) : ils valent quel que soit le niveau d'imbrication.
// Ne jamais désactiver ces règles localement : si l'une bloque, le code est dans la mauvaise couche.
// ---------------------------------------------------------------------------------------------

const escape = (name) => name.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
const builtins = builtinModules.filter((name) => !name.startsWith("_")).map(escape);

/** Tout module Node : `node:xxx` ou nom nu (`fs`, `fs/promises`, `path`…). */
const NODE_BUILTIN = `^(?:node:.*|(?:${builtins.join("|")})(?:/.*)?)$`;
/** Modules Node d'entrée/sortie (fichiers, réseau, processus, système). */
const NODE_IO = `^(?:node:)?(?:fs|fs/promises|net|http|https|http2|tls|dgram|dns|dns/promises|child_process|cluster|worker_threads|os|readline|repl|inspector|vm)(?:/.*)?$`;
const CLAUDE_SDK = "^@anthropic-ai/";
const WS = "^ws(?:/.*)?$";

const pattern = (regex, message) => ({ regex, message });

const P = {
  sdk: pattern(
    CLAUDE_SDK,
    "Le SDK Claude est un détail d'infrastructure : passer par un port (ex. AgentSessionLauncher).",
  ),
  ws: pattern(WS, "`ws` relève de la couche interface (serveur WebSocket) : passer par un port."),
  nodeAll: pattern(
    NODE_BUILTIN,
    "Le domaine est pur : aucun module Node (fichiers, chemins, crypto, horloge passent par des ports).",
  ),
  nodeIo: pattern(
    NODE_IO,
    "Pas d'entrée/sortie dans la couche application : passer par un port implémenté en infrastructure.",
  ),
  upperFromDomain: pattern(
    "(?:^|/)(?:application|infrastructure|interface)(?:/|$)",
    "Le domaine ne dépend d'aucune autre couche (domain ← application ← infrastructure / interface).",
  ),
  upperFromApplication: pattern(
    "(?:^|/)(?:infrastructure|interface)(?:/|$)",
    "La couche application ne dépend que du domaine et de ses ports, jamais des adapters.",
  ),
  // Anticipe la séparation de `packages/shared` (voir l'ADR) : les DTO de transport restent aux
  // frontières (interface / infrastructure).
  contracts: pattern(
    "^@open-space/shared/contracts(?:/.*)?$",
    "Les contrats de transport (protocole WebSocket) sont des DTO : les traduire en interface, pas dans le cœur.",
  ),
  // Liste blanche du domaine : en dehors de ses propres fichiers (relatifs), du shared kernel et de
  // Vitest (tests), aucune dépendance externe.
  externalFromDomain: pattern(
    "^(?!\\.|@open-space/shared(?:/|$)|vitest(?:/|$)|node:|@anthropic-ai/|ws(?:/|$))(?!(?:" +
      builtins.join("|") +
      ")(?:/|$)).+",
    "Le domaine n'importe que ses propres fichiers et @open-space/shared (aucune bibliothèque externe).",
  ),
};

/** Globals interdits dans le domaine du bridge : effets de bord et non-déterminisme. */
const DOMAIN_RESTRICTED_GLOBALS = [
  "process",
  "Buffer",
  "setTimeout",
  "setInterval",
  "setImmediate",
  "clearTimeout",
  "clearInterval",
  "clearImmediate",
  "fetch",
  "console",
].map((name) => ({
  name,
  message: `« ${name} » est un effet de bord : le domaine le reçoit via un port (Clock, Logger…).`,
}));

export default tseslint.config(
  { ignores: ["**/dist/**", "**/node_modules/**", "**/coverage/**", "apps/web/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: globals.node },
    rules: {
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
    },
  },
  // Bridge — domaine : pur, sans I/O, sans SDK, sans couche supérieure.
  {
    files: ["apps/bridge/src/domain/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [P.sdk, P.ws, P.nodeAll, P.upperFromDomain, P.contracts, P.externalFromDomain],
        },
      ],
      "no-restricted-globals": ["error", ...DOMAIN_RESTRICTED_GLOBALS],
      "no-restricted-properties": [
        "error",
        { object: "Date", property: "now", message: "Horloge : injecter un port Clock." },
        { object: "Math", property: "random", message: "Aléa : injecter un port (IdGenerator…)." },
      ],
    },
  },
  // Bridge — application : cas d'usage, orchestrent le domaine via des ports.
  {
    files: ["apps/bridge/src/application/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [P.sdk, P.ws, P.nodeIo, P.upperFromApplication, P.contracts] },
      ],
      "no-restricted-globals": [
        "error",
        {
          name: "process",
          message: "Configuration et environnement : injectés par la racine de composition.",
        },
        { name: "fetch", message: "Réseau : passer par un port implémenté en infrastructure." },
      ],
    },
  },
  // Shared kernel : uniquement des types et des constantes, aucune dépendance (même pas Node).
  {
    files: ["packages/shared/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            pattern(
              "^(?!\\.).+",
              "packages/shared ne contient que des types et des constantes : aucune dépendance, pas même Node.",
            ),
          ],
        },
      ],
      "no-restricted-globals": [
        "error",
        ...["process", "Buffer", "window", "document", "localStorage", "WebSocket", "fetch"].map(
          (name) => ({
            name,
            message: `« ${name} » est propre à un environnement : interdit dans shared.`,
          }),
        ),
      ],
    },
  },
);
