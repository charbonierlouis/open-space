// Configuration ESLint partagée par les packages Node (bridge, shared).
// L'app Next.js (apps/web) a sa propre configuration basée sur eslint-config-next.
import js from "@eslint/js";
import globals from "globals";
import { builtinModules } from "node:module";
import path from "node:path";
import tseslint from "typescript-eslint";
import {
  EFFECT_GLOBALS,
  EFFECT_PROPERTIES,
  EFFECT_SYNTAX,
  NO_VI_MOCK,
  layerBoundaries,
  layerTarget,
} from "./tooling/eslint/layer-boundaries.mjs";

// ---------------------------------------------------------------------------------------------
// Règle de dépendance entre couches (ADR : docs/architecture.md).
//   domain ← application ← infrastructure / interface, jamais l'inverse.
// Les motifs sont des expressions régulières appliquées au spécificateur d'import tel qu'écrit
// (`ws`, `node:fs`, `../infrastructure/x`…) : ils valent quel que soit le niveau d'imbrication et
// donnent un message explicite. La liste blanche stricte (relatifs **résolus** dans les couches
// permises, paquets autorisés) est la règle locale `layers/allowed-imports`
// (tooling/eslint/layer-boundaries.mjs). `import type` d'un module interdit est aussi refusé.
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
  // Import racine de `@open-space/shared` : il réexporte aussi les contrats de transport. Le cœur
  // importe `@open-space/shared/domain`, l'interface et l'infrastructure `.../contracts`.
  sharedRoot: pattern(
    "^@open-space/shared$",
    "Importer `@open-space/shared/domain` (shared kernel) : l'import racine réexporte aussi les contrats de transport.",
  ),
  // Anticipe la séparation de `packages/shared` (voir l'ADR) : les DTO de transport restent aux
  // frontières (interface / infrastructure).
  contracts: pattern(
    "^@open-space/shared/contracts(?:/.*)?$",
    "Les contrats de transport (protocole WebSocket) sont des DTO : les traduire en interface, pas dans le cœur.",
  ),
};

/** Racine des sources du bridge, en chemin absolu POSIX échappé pour une expression régulière. */
const BRIDGE_SRC = escape(
  path
    .join(import.meta.dirname, "apps/bridge/src")
    .split(path.sep)
    .join("/"),
);
/** Racine des sources de la coque de bureau, même format que `BRIDGE_SRC`. */
const DESKTOP_SRC = escape(
  path
    .join(import.meta.dirname, "apps/desktop/src")
    .split(path.sep)
    .join("/"),
);
/** Racine des sources de `packages/shared`, même format que `BRIDGE_SRC`. */
const SHARED_SRC = escape(
  path
    .join(import.meta.dirname, "packages/shared/src")
    .split(path.sep)
    .join("/"),
);
const SHARED = "^@open-space/shared(?:/|$)";
const VITEST = "^vitest(?:/|$)";

/** Globals interdits dans le domaine du bridge : effets de bord, non-déterminisme, `Buffer`. */
const DOMAIN_RESTRICTED_GLOBALS = [
  ...EFFECT_GLOBALS,
  { name: "Buffer", message: "« Buffer » est propre à Node : le domaine est du TypeScript pur." },
];

export default tseslint.config(
  { ignores: ["**/dist/**", "**/node_modules/**", "**/coverage/**", "apps/web/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    plugins: { layers: layerBoundaries },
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
          patterns: [P.sdk, P.ws, P.nodeAll, P.upperFromDomain, P.contracts, P.sharedRoot],
        },
      ],
      // Liste blanche : relatifs résolus sous src/domain, shared kernel, Vitest (tests).
      "layers/allowed-imports": [
        "error",
        {
          layer: "domain",
          relativeTargets: [layerTarget(BRIDGE_SRC, "domain")],
          packages: [SHARED, VITEST],
        },
      ],
      "no-restricted-globals": ["error", ...DOMAIN_RESTRICTED_GLOBALS],
      "no-restricted-properties": ["error", ...EFFECT_PROPERTIES],
      "no-restricted-syntax": ["error", ...EFFECT_SYNTAX],
    },
  },
  // Bridge — application : cas d'usage, orchestrent le domaine via des ports.
  {
    files: ["apps/bridge/src/application/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [P.sdk, P.ws, P.nodeIo, P.upperFromApplication, P.contracts, P.sharedRoot],
        },
      ],
      // Liste blanche stricte : relatifs résolus sous src/domain ou src/application, shared,
      // Vitest (tests), `node:path` (calcul de chemins pur, sans I/O).
      "layers/allowed-imports": [
        "error",
        {
          layer: "application",
          relativeTargets: [
            layerTarget(BRIDGE_SRC, "domain"),
            layerTarget(BRIDGE_SRC, "application"),
          ],
          packages: [SHARED, VITEST, "^node:path(?:/posix)?$"],
        },
      ],
      "no-restricted-globals": ["error", ...EFFECT_GLOBALS],
      "no-restricted-properties": ["error", ...EFFECT_PROPERTIES],
      "no-restricted-syntax": ["error", ...EFFECT_SYNTAX],
    },
  },
  // Tests de domain et d'application : ils peuvent importer les doubles de `src/testing/**` (faux
  // en mémoire des ports). Le code de production de ces couches, lui, ne le peut pas.
  {
    files: ["apps/bridge/src/domain/**/*.test.ts"],
    rules: {
      "layers/allowed-imports": [
        "error",
        {
          layer: "domain (tests)",
          relativeTargets: [layerTarget(BRIDGE_SRC, "domain"), layerTarget(BRIDGE_SRC, "testing")],
          packages: [SHARED, VITEST],
        },
      ],
    },
  },
  {
    files: ["apps/bridge/src/application/**/*.test.ts"],
    rules: {
      "layers/allowed-imports": [
        "error",
        {
          layer: "application (tests)",
          relativeTargets: [
            layerTarget(BRIDGE_SRC, "domain"),
            layerTarget(BRIDGE_SRC, "application"),
            layerTarget(BRIDGE_SRC, "testing"),
          ],
          packages: [SHARED, VITEST, "^node:path(?:/posix)?$"],
        },
      ],
    },
  },
  // Doubles en mémoire (`src/testing/**`) : importables par les tests de domain / application, donc
  // eux-mêmes limités au domaine et à l'application (ni infrastructure, ni interface, ni SDK).
  // Les assemblages de bout en bout vivent à côté des tests serveur, pas ici.
  {
    files: ["apps/bridge/src/testing/**/*.ts"],
    rules: {
      "layers/allowed-imports": [
        "error",
        {
          layer: "testing (doubles en mémoire)",
          relativeTargets: [
            layerTarget(BRIDGE_SRC, "domain"),
            layerTarget(BRIDGE_SRC, "application"),
            layerTarget(BRIDGE_SRC, "testing"),
          ],
          packages: [SHARED, VITEST, "^node:path(?:/posix)?$"],
        },
      ],
    },
  },
  // Tests de cas d'usage : doubles de ports, jamais de vi.mock de module.
  {
    files: ["apps/bridge/src/application/**/*.test.ts"],
    rules: { "no-restricted-properties": ["error", ...EFFECT_PROPERTIES, NO_VI_MOCK] },
  },
  // Coque de bureau (apps/desktop, #79) — domaine : pur, sans Electron, sans Node, sans bibliothèque.
  {
    files: ["apps/desktop/src/domain/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            P.nodeAll,
            P.upperFromDomain,
            pattern(
              "^electron(?:/.*)?$",
              "Electron est un détail d'infrastructure : passer par un port (TrayView, BridgeProcess…).",
            ),
          ],
        },
      ],
      "layers/allowed-imports": [
        "error",
        {
          layer: "desktop/domain",
          relativeTargets: [layerTarget(DESKTOP_SRC, "domain")],
          packages: [VITEST],
        },
      ],
      "no-restricted-globals": ["error", ...DOMAIN_RESTRICTED_GLOBALS],
      "no-restricted-properties": ["error", ...EFFECT_PROPERTIES],
      "no-restricted-syntax": ["error", ...EFFECT_SYNTAX],
    },
  },
  // Coque de bureau — application : cas d'usage et ports, jamais d'adapter.
  {
    files: ["apps/desktop/src/application/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            P.nodeAll,
            P.upperFromApplication,
            pattern(
              "^electron(?:/.*)?$",
              "Electron est un détail d'infrastructure : passer par un port (TrayView, BridgeProcess…).",
            ),
          ],
        },
      ],
      "layers/allowed-imports": [
        "error",
        {
          layer: "desktop/application",
          relativeTargets: [
            layerTarget(DESKTOP_SRC, "domain"),
            layerTarget(DESKTOP_SRC, "application"),
          ],
          packages: [VITEST],
        },
      ],
      "no-restricted-globals": ["error", ...EFFECT_GLOBALS],
      "no-restricted-properties": ["error", ...EFFECT_PROPERTIES],
      "no-restricted-syntax": ["error", ...EFFECT_SYNTAX],
    },
  },
  // Tests de domain et d'application de la coque : doubles de `src/testing/**` permis.
  {
    files: ["apps/desktop/src/domain/**/*.test.ts", "apps/desktop/src/application/**/*.test.ts"],
    rules: {
      "layers/allowed-imports": [
        "error",
        {
          layer: "desktop (tests)",
          relativeTargets: [
            layerTarget(DESKTOP_SRC, "domain"),
            layerTarget(DESKTOP_SRC, "application"),
            layerTarget(DESKTOP_SRC, "testing"),
          ],
          packages: [VITEST],
        },
      ],
    },
  },
  // Doubles en mémoire de la coque : limités au domaine et à l'application.
  {
    files: ["apps/desktop/src/testing/**/*.ts"],
    rules: {
      "layers/allowed-imports": [
        "error",
        {
          layer: "desktop/testing (doubles en mémoire)",
          relativeTargets: [
            layerTarget(DESKTOP_SRC, "domain"),
            layerTarget(DESKTOP_SRC, "application"),
            layerTarget(DESKTOP_SRC, "testing"),
          ],
          packages: [VITEST],
        },
      ],
    },
  },
  {
    files: ["apps/desktop/src/application/**/*.test.ts"],
    rules: { "no-restricted-properties": ["error", ...EFFECT_PROPERTIES, NO_VI_MOCK] },
  },
  // Shared kernel : types, constantes et règles pures, aucune dépendance (même pas Node).
  {
    files: ["packages/shared/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            pattern(
              "^(?!\\.).+",
              "packages/shared ne contient que des types, des constantes et des règles pures : aucune dépendance, pas même Node.",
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
  // Shared kernel (`packages/shared/src/domain`) : ne dépend pas des contrats de transport (les DTO
  // de `contracts/` se réfèrent au domaine, jamais l'inverse). Règle distincte de
  // `no-restricted-imports` ci-dessus, qui reste donc active (aucune dépendance).
  {
    files: ["packages/shared/src/domain/**/*.ts"],
    rules: {
      "layers/allowed-imports": [
        "error",
        {
          layer: "shared/domain",
          relativeTargets: [layerTarget(SHARED_SRC, "domain")],
          packages: [],
        },
      ],
    },
  },
  // Tests du shared kernel et leur configuration : Vitest seulement (outil de test, absent du code
  // livré). Le code de production de `packages/shared` reste sans aucune dépendance.
  {
    files: ["packages/shared/src/**/*.test.ts", "packages/shared/vitest.config.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            pattern(
              "^(?!\\.|vitest(?:/|$)).+",
              "Les tests de packages/shared n'importent que Vitest et des modules relatifs.",
            ),
          ],
        },
      ],
      "layers/allowed-imports": [
        "error",
        {
          layer: "shared (tests)",
          relativeTargets: [layerTarget(SHARED_SRC, "domain")],
          packages: [VITEST],
        },
      ],
    },
  },
);
