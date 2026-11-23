import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// ---------------------------------------------------------------------------------------------
// Règle de dépendance entre couches (ADR : docs/architecture.md).
// Chaque fonctionnalité vit dans `src/features/<contexte>/{domain,application,infrastructure,ui}` :
//   domain ← application ← infrastructure / ui (et `src/app`, qui ne fait que composer).
// `domain` et `application` sont du TypeScript pur : ni React, ni Next, ni API du navigateur.
// Les motifs sont des expressions régulières sur le spécificateur d'import (`react`, `next/link`,
// `@/features/x/infrastructure/y`, `../ui/z`…). Ne jamais les désactiver localement : si l'une
// bloque, le code est dans la mauvaise couche.
// ---------------------------------------------------------------------------------------------

const pattern = (regex, message) => ({ regex, message });

const P = {
  react: pattern(
    "^react(?:-dom)?(?:/.*)?$",
    "React relève de la couche ui : domain et application sont du TypeScript pur.",
  ),
  next: pattern(
    "^next(?:/.*)?$",
    "Next.js relève de src/app et de la couche ui : domain et application sont du TypeScript pur.",
  ),
  node: pattern("^node:", "Le code web s'exécute dans le navigateur : aucun module Node."),
  upperFromDomain: pattern(
    "(?:^|/)(?:application|infrastructure|ui|components|app)(?:/|$)",
    "Le domaine ne dépend d'aucune autre couche (domain ← application ← infrastructure / ui).",
  ),
  upperFromApplication: pattern(
    "(?:^|/)(?:infrastructure|ui|components|app)(?:/|$)",
    "La couche application ne dépend que du domaine et de ses ports, jamais des adapters ni de l'UI.",
  ),
  contracts: pattern(
    "^@open-space/shared/contracts(?:/.*)?$",
    "Les contrats de transport (protocole WebSocket) sont des DTO : les traduire en infrastructure.",
  ),
  // Liste blanche du domaine : ses propres fichiers, le shared kernel, l'alias `@/` (filtré par
  // les motifs de couche ci-dessus) et Vitest (tests).
  externalFromDomain: pattern(
    "^(?!\\.|@/|@open-space/shared(?:/|$)|vitest(?:/|$)|react|next(?:/|$)|node:).+",
    "Le domaine n'importe que ses propres fichiers et @open-space/shared (aucune bibliothèque externe).",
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
  {
    files: DOMAIN,
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [P.react, P.next, P.node, P.upperFromDomain, P.contracts, P.externalFromDomain],
        },
      ],
      "no-restricted-globals": ["error", ...restrictedGlobals],
      "no-restricted-properties": [
        "error",
        ...restrictedProperties,
        { object: "Date", property: "now", message: "Horloge : injecter un port Clock." },
        { object: "Math", property: "random", message: "Aléa : injecter un port." },
      ],
    },
  },
  {
    files: APPLICATION,
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [P.react, P.next, P.node, P.upperFromApplication, P.contracts] },
      ],
      "no-restricted-globals": ["error", ...restrictedGlobals],
      "no-restricted-properties": ["error", ...restrictedProperties],
    },
  },
]);

export default eslintConfig;
