// Plugin ESLint local : règle de dépendance entre couches (ADR : docs/architecture.md).
//
// `no-restricted-imports` ne voit que le spécificateur tel qu'écrit : `../../tool-guard` depuis
// `src/domain/sessions/` ne contient aucun nom de couche et passerait. Cette règle **résout** les
// chemins relatifs à partir du fichier courant et vérifie que la cible reste dans une couche
// autorisée ; les spécificateurs non relatifs doivent figurer dans une liste blanche.
//
// Partagé par `eslint.config.mjs` (bridge, shared) et `apps/web/eslint.config.mjs` : un seul
// module, sans dépendance (uniquement `node:path`).
import path from "node:path";

const toPosix = (p) => p.split(path.sep).join("/");

/** Visiteurs de tous les spécificateurs d'import (statique, dynamique, `export … from`, types). */
const importVisitors = (check) => ({
  ImportDeclaration: (node) => check(node.source),
  ExportAllDeclaration: (node) => check(node.source),
  ExportNamedDeclaration: (node) => check(node.source),
  ImportExpression: (node) => check(node.source),
  TSImportEqualsDeclaration: (node) => {
    if (node.moduleReference?.type === "TSExternalModuleReference") {
      check(node.moduleReference.expression);
    }
  },
  // `import("x").Type` dans une annotation de type.
  TSImportType: (node) => check(node.argument?.literal ?? node.argument),
});

/** @type {import("eslint").Rule.RuleModule} */
const allowedImports = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Liste blanche des imports d'une couche : relatifs résolus dans les couches permises, paquets autorisés.",
    },
    schema: [
      {
        type: "object",
        properties: {
          // Nom de la couche, pour le message.
          layer: { type: "string" },
          // Expressions régulières appliquées au chemin absolu (POSIX) de la cible d'un import relatif.
          relativeTargets: { type: "array", items: { type: "string" } },
          // Expressions régulières appliquées aux spécificateurs non relatifs (`vitest`, `@/…`).
          packages: { type: "array", items: { type: "string" } },
        },
        required: ["layer", "relativeTargets", "packages"],
        additionalProperties: false,
      },
    ],
    messages: {
      relative:
        "La couche « {{layer}} » ne peut pas importer « {{source}} » : la cible sort des couches permises (domain ← application ← infrastructure / interface).",
      package:
        "La couche « {{layer}} » ne peut pas importer « {{source}} » : hors de sa liste blanche (voir docs/architecture.md).",
    },
  },
  create(context) {
    const { layer, relativeTargets, packages } = context.options[0];
    const targetRegexes = relativeTargets.map((r) => new RegExp(r));
    const packageRegexes = packages.map((r) => new RegExp(r));
    const dir = path.dirname(context.filename);

    const check = (node) => {
      if (!node || node.type !== "Literal" || typeof node.value !== "string") return;
      const source = node.value;
      if (source.startsWith(".")) {
        const target = toPosix(path.resolve(dir, source));
        if (!targetRegexes.some((r) => r.test(target))) {
          context.report({ node, messageId: "relative", data: { layer, source } });
        }
      } else if (!packageRegexes.some((r) => r.test(source))) {
        context.report({ node, messageId: "package", data: { layer, source } });
      }
    };

    return importVisitors(check);
  },
};

/**
 * Bounded contexts étanches : un fichier de `features/<contexte>/` n'importe rien d'un autre
 * `features/<autre>/` (ni relatif résolu, ni alias `@/features/<autre>/…`). Les contextes ne
 * partagent que le shared kernel (`@open-space/shared/domain`).
 *
 * @type {import("eslint").Rule.RuleModule}
 */
const noCrossContext = {
  meta: {
    type: "problem",
    docs: { description: "Interdit d'importer un autre bounded context (features/<autre>/…)." },
    schema: [
      {
        type: "object",
        properties: {
          // Chemin absolu POSIX de `src/features`.
          featuresRoot: { type: "string" },
          // Préfixe de l'alias vers `src/features` (ex. `@/features/`).
          alias: { type: "string" },
        },
        required: ["featuresRoot", "alias"],
        additionalProperties: false,
      },
    ],
    messages: {
      crossContext:
        "Le contexte « {{own}} » ne peut pas importer le contexte « {{other}} » (« {{source}} ») : les contextes ne partagent que le shared kernel (@open-space/shared/domain). Voir docs/architecture.md.",
    },
  },
  create(context) {
    const { featuresRoot, alias } = context.options[0];
    const root = `${featuresRoot.replace(/\/$/, "")}/`;
    const contextOf = (absolutePath) =>
      absolutePath.startsWith(root) ? absolutePath.slice(root.length).split("/")[0] : null;
    const own = contextOf(toPosix(context.filename));
    if (own === null) return {};
    const dir = path.dirname(context.filename);

    const check = (node) => {
      if (!node || node.type !== "Literal" || typeof node.value !== "string") return;
      const source = node.value;
      let other = null;
      if (source.startsWith(".")) other = contextOf(toPosix(path.resolve(dir, source)));
      else if (source.startsWith(alias)) other = source.slice(alias.length).split("/")[0];
      if (other !== null && other !== own) {
        context.report({ node, messageId: "crossContext", data: { own, other, source } });
      }
    };
    return importVisitors(check);
  },
};

export const layerBoundaries = {
  rules: { "allowed-imports": allowedImports, "no-cross-context": noCrossContext },
};

/**
 * Racine d'une couche dans un chemin absolu POSIX : `<base>/<couche>` suivi de `/` ou de la fin
 * (import d'un `index`). `base` est une expression régulière (ex. `/apps/bridge/src`).
 */
export const layerTarget = (base, layerName) => `${base}/${layerName}(?:/|$)`;

/** Globals à effet de bord ou non déterministes, interdits dans domain et application. */
export const EFFECT_GLOBALS = [
  "process",
  "setTimeout",
  "setInterval",
  "clearTimeout",
  "clearInterval",
  "setImmediate",
  "clearImmediate",
  "queueMicrotask",
  "console",
  "crypto",
  "performance",
  "fetch",
].map((name) => ({
  name,
  message: `« ${name} » est un effet de bord : le recevoir via un port (Clock, Scheduler, Logger, IdGenerator…).`,
}));

/** `Date.now()` et `Math.random()` : horloge et aléa passent par des ports. */
export const EFFECT_PROPERTIES = [
  { object: "Date", property: "now", message: "Horloge : injecter un port Clock." },
  {
    object: "Math",
    property: "random",
    message: "Aléa : injecter un port (Random, IdGenerator…).",
  },
];

/** Sélecteurs `no-restricted-syntax` communs à domain et application. */
export const EFFECT_SYNTAX = [
  {
    selector: "NewExpression[callee.name='Date'][arguments.length=0]",
    message:
      "`new Date()` lit l'horloge : injecter un port Clock (ou passer l'instant en paramètre).",
  },
  {
    selector: "ImportExpression",
    message:
      "Pas d'import() dynamique dans domain / application : il échappe à la vérification des couches.",
  },
];

/** `vi.mock` de module interdit dans les tests de cas d'usage : utiliser des doubles de ports. */
export const NO_VI_MOCK = {
  object: "vi",
  property: "mock",
  message:
    "Pas de vi.mock dans les tests de cas d'usage : injecter un double de port écrit à la main (src/testing/).",
};
