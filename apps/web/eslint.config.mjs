import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import path from "node:path";
import {
  EFFECT_GLOBALS,
  EFFECT_PROPERTIES,
  EFFECT_SYNTAX,
  NO_VI_MOCK,
  layerBoundaries,
  layerTarget,
} from "../../tooling/eslint/layer-boundaries.mjs";

// ---------------------------------------------------------------------------------------------
// Règle de dépendance entre couches (ADR : docs/architecture.md).
// Chaque fonctionnalité vit dans `src/features/<contexte>/{domain,application,infrastructure,ui}` :
//   domain ← application ← infrastructure / ui (et `src/app`, qui ne fait que composer).
// `domain` et `application` sont du TypeScript pur : ni React, ni Next, ni API du navigateur.
// Les motifs sont des expressions régulières sur le spécificateur d'import (`react`, `next/link`,
// `@/features/x/infrastructure/y`, `../ui/z`…) et donnent un message explicite. La liste blanche
// stricte (relatifs **résolus** dans `features/<contexte>/<couche>`, alias `@/` limités, paquets
// autorisés) est la règle locale `layers/allowed-imports` (tooling/eslint/layer-boundaries.mjs).
// `import type` d'un module interdit est aussi refusé. Ne jamais les désactiver localement : si
// l'une bloque, le code est dans la mauvaise couche.
// ---------------------------------------------------------------------------------------------

const pattern = (regex, message) => ({ regex, message });

const P = {
  react: pattern(
    "^react(?:-dom)?(?:/|$)",
    "React relève de la couche ui : domain et application sont du TypeScript pur.",
  ),
  next: pattern(
    "^next(?:/.*)?$",
    "Next.js relève de src/app et de la couche ui : domain et application sont du TypeScript pur.",
  ),
  node: pattern("^node:", "Le code web s'exécute dans le navigateur : aucun module Node."),
  upperFromDomain: pattern(
    "(?:^|/)(?:application|infrastructure|interface|ui|components|app)(?:/|$)",
    "Le domaine ne dépend d'aucune autre couche (domain ← application ← infrastructure / ui).",
  ),
  upperFromApplication: pattern(
    "(?:^|/)(?:infrastructure|interface|ui|components|app)(?:/|$)",
    "La couche application ne dépend que du domaine et de ses ports, jamais des adapters ni de l'UI.",
  ),
  // Import racine de `@open-space/shared` : il réexporte aussi les contrats de transport. Le cœur
  // importe `@open-space/shared/domain` (shared kernel).
  sharedRoot: pattern(
    "^@open-space/shared$",
    "Importer `@open-space/shared/domain` (shared kernel) : l'import racine réexporte aussi les contrats de transport.",
  ),
  contracts: pattern(
    "^@open-space/shared/contracts(?:/.*)?$",
    "Les contrats de transport (protocole WebSocket) sont des DTO : les traduire en infrastructure.",
  ),
  // Organisation (#5) : l'accès aux données ne vit que dans les adapters d'infrastructure.
  dataAccess: pattern(
    "^(?:drizzle-orm|drizzle-kit|pg|postgres|@electric-sql/pglite|@neondatabase/serverless|@vercel/postgres)(?:/|$)",
    "Accès aux données (Drizzle, pg, PGlite, Neon) : uniquement dans features/<contexte>/infrastructure, derrière un port de la couche application.",
  ),
  // Code serveur (adapters base de données, entrées HTTP et racine de composition serveur) : jamais
  // importé par l'UI, qui peut s'exécuter dans le navigateur.
  serverOnlyFromUi: pattern(
    "(?:^|/)(?:infrastructure/db|interface)(?:/|$)",
    "L'UI peut s'exécuter dans le navigateur : ni adapter base de données (infrastructure/db) ni couche interface (HTTP, composition serveur). Passer par l'API.",
  ),
  infrastructureFromApp: pattern(
    "(?:^|/)infrastructure(?:/|$)",
    "src/app ne fait que router : un route handler appelle features/<contexte>/interface, une page compose features/<contexte>/ui.",
  ),
  upperFromInfrastructure: pattern(
    "(?:^|/)(?:interface|ui|components|app)(?:/|$)",
    "Un adapter d'infrastructure ne dépend ni de l'interface, ni de l'UI, ni du routage (src/app).",
  ),
};

/** API du navigateur : uniquement derrière un port, implémenté en infrastructure. */
const BROWSER_GLOBALS = [
  "window",
  "document",
  "navigator",
  "location",
  "localStorage",
  "sessionStorage",
  "WebSocket",
  "fetch",
  "indexedDB",
];
const restrictedGlobals = BROWSER_GLOBALS.map((name) => ({
  name,
  message: `« ${name} » est une API du navigateur : passer par un port implémenté en infrastructure.`,
}));
// `globalThis.WebSocket`, `window.localStorage`… contournent `no-restricted-globals`.
const restrictedProperties = ["globalThis", "self"].flatMap((object) =>
  BROWSER_GLOBALS.map((property) => ({
    object,
    property,
    message: `« ${object}.${property} » est une API du navigateur : passer par un port.`,
  })),
);

const DOMAIN = ["src/**/domain/**/*.{ts,tsx}"];
const APPLICATION = ["src/**/application/**/*.{ts,tsx}"];
const INFRASTRUCTURE = ["src/**/infrastructure/**/*.{ts,tsx}"];
const UI = ["src/**/ui/**/*.{ts,tsx}"];

const FEATURES_ROOT = path
  .join(import.meta.dirname, "src/features")
  .split(path.sep)
  .join("/");
const escape = (value) => value.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
/** `src/features` en chemin absolu POSIX, échappé ; une couche = `features/<contexte>/<couche>`. */
const FEATURES = `${escape(
  path
    .join(import.meta.dirname, "src/features")
    .split(path.sep)
    .join("/"),
)}/[^/]+`;
/** `src` en chemin absolu POSIX, échappé ; `layerTarget(SRC, "testing")` désigne `src/testing` (doubles de ports en mémoire, importables par les tests de domain / application). */
const SRC = `${escape(
  path
    .join(import.meta.dirname, "src")
    .split(path.sep)
    .join("/"),
)}`;
const SHARED = "^@open-space/shared(?:/|$)";
const VITEST = "^vitest(?:/|$)";
const effectGlobals = [
  ...restrictedGlobals,
  ...EFFECT_GLOBALS.filter(({ name }) => name !== "fetch"),
];

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Rapports de couverture générés par `pnpm test`.
    "coverage/**",
  ]),
  { plugins: { layers: layerBoundaries } },
  // Bounded contexts étanches : `features/<contexte>/` n'importe jamais un autre contexte (ils ne
  // partagent que le shared kernel). Règle indépendante des blocs de couches ci-dessous.
  {
    files: ["src/features/**/*.{ts,tsx}"],
    rules: {
      "layers/no-cross-context": ["error", { featuresRoot: FEATURES_ROOT, alias: "@/features/" }],
    },
  },
  // Accès aux données confiné à l'infrastructure (Organisation, #5) : interface, src/app, security…
  // Placé avant les blocs de couches : pour un même fichier, le dernier bloc qui configure
  // `no-restricted-imports` l'emporte. domain, application et testing refusent déjà ces paquets
  // par leur liste blanche ; ui et infrastructure ont leur bloc dédié ci-dessous.
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: [...DOMAIN, ...APPLICATION, ...INFRASTRUCTURE, ...UI, "src/testing/**"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [P.dataAccess] }],
    },
  },
  {
    files: ["src/app/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [P.dataAccess, P.infrastructureFromApp] }],
    },
  },
  {
    files: UI,
    rules: {
      "no-restricted-imports": ["error", { patterns: [P.dataAccess, P.serverOnlyFromUi] }],
    },
  },
  {
    files: INFRASTRUCTURE,
    rules: {
      "no-restricted-imports": ["error", { patterns: [P.upperFromInfrastructure] }],
    },
  },
  {
    files: DOMAIN,
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [P.react, P.next, P.node, P.upperFromDomain, P.contracts, P.sharedRoot],
        },
      ],
      // Liste blanche : relatifs résolus dans un features/<contexte>/domain, alias vers un domaine,
      // shared kernel, Vitest (tests). Toute bibliothèque tierce est refusée.
      "layers/allowed-imports": [
        "error",
        {
          layer: "domain",
          relativeTargets: [layerTarget(FEATURES, "domain")],
          packages: ["^@/features/[^/]+/domain/", SHARED, VITEST],
        },
      ],
      "no-restricted-globals": ["error", ...effectGlobals],
      "no-restricted-properties": ["error", ...restrictedProperties, ...EFFECT_PROPERTIES],
      "no-restricted-syntax": ["error", ...EFFECT_SYNTAX],
    },
  },
  {
    files: APPLICATION,
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [P.react, P.next, P.node, P.upperFromApplication, P.contracts, P.sharedRoot],
        },
      ],
      // Liste blanche : relatifs résolus dans un features/<contexte>/{domain,application}, alias
      // équivalents, shared, Vitest (tests).
      "layers/allowed-imports": [
        "error",
        {
          layer: "application",
          relativeTargets: [layerTarget(FEATURES, "domain"), layerTarget(FEATURES, "application")],
          packages: ["^@/features/[^/]+/(?:domain|application)/", SHARED, VITEST],
        },
      ],
      "no-restricted-globals": ["error", ...effectGlobals],
      "no-restricted-properties": ["error", ...restrictedProperties, ...EFFECT_PROPERTIES],
      "no-restricted-syntax": ["error", ...EFFECT_SYNTAX],
    },
  },
  // Tests de domain et d'application : ils peuvent importer les doubles de `src/testing/**` (faux
  // en mémoire des ports). Le code de production de ces couches, lui, ne le peut pas.
  {
    files: ["src/**/domain/**/*.test.{ts,tsx}"],
    rules: {
      "layers/allowed-imports": [
        "error",
        {
          layer: "domain (tests)",
          relativeTargets: [layerTarget(FEATURES, "domain"), layerTarget(SRC, "testing")],
          packages: ["^@/features/[^/]+/domain/", SHARED, VITEST],
        },
      ],
    },
  },
  {
    files: ["src/**/application/**/*.test.{ts,tsx}"],
    rules: {
      "layers/allowed-imports": [
        "error",
        {
          layer: "application (tests)",
          relativeTargets: [
            layerTarget(FEATURES, "domain"),
            layerTarget(FEATURES, "application"),
            layerTarget(SRC, "testing"),
          ],
          packages: ["^@/features/[^/]+/(?:domain|application)/", SHARED, VITEST],
        },
      ],
    },
  },
  // Doubles en mémoire (`src/testing/**`) : importés par les tests de domain / application, donc
  // eux-mêmes limités au domaine et à l'application (ni infrastructure, ni ui, ni navigateur).
  {
    files: ["src/testing/**/*.{ts,tsx}"],
    rules: {
      "layers/allowed-imports": [
        "error",
        {
          layer: "testing (doubles en mémoire)",
          relativeTargets: [
            layerTarget(FEATURES, "domain"),
            layerTarget(FEATURES, "application"),
            layerTarget(SRC, "testing"),
          ],
          packages: ["^@/features/[^/]+/(?:domain|application)/", SHARED, VITEST],
        },
      ],
      "no-restricted-imports": ["error", { patterns: [P.react, P.next, P.node, P.contracts] }],
      "no-restricted-globals": ["error", ...effectGlobals],
      "no-restricted-properties": ["error", ...restrictedProperties, ...EFFECT_PROPERTIES],
      "no-restricted-syntax": ["error", ...EFFECT_SYNTAX],
    },
  },
  // Tests de cas d'usage : doubles de ports, jamais de vi.mock de module.
  {
    files: ["src/**/application/**/*.test.{ts,tsx}"],
    rules: {
      "no-restricted-properties": [
        "error",
        ...restrictedProperties,
        ...EFFECT_PROPERTIES,
        NO_VI_MOCK,
      ],
    },
  },
]);

export default eslintConfig;
