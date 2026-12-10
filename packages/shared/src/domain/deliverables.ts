/**
 * Shared kernel — Livrables (#124) : artefacts produits par les agents (maquette HTML, plan
 * Markdown, schéma Mermaid, CSV…). Vocabulaire, table des types et règles de chemins que le web et
 * le bridge appliquent à l'identique ; uniquement des constantes : la déduction du type, le test
 * « sensible » et la normalisation des chemins vivent dans le domaine de chaque app (voir
 * docs/architecture.md, « Livrables (#124) »).
 */

/**
 * Types de livrables (liste fermée) : ceux du socle (#124) et les formats avancés (#153 : Word,
 * Excel, PowerPoint, notebook, audio, vidéo) ; `other` : fiche avec « Télécharger ». Alimente la
 * contrainte `CHECK` de la table des livrables : tout ajout passe par une migration.
 */
export const DELIVERABLE_KINDS = [
  "html",
  "markdown",
  "mermaid",
  "image",
  "csv",
  "subtitles",
  "pdf",
  "json",
  "code",
  "text",
  "document",
  "spreadsheet",
  "presentation",
  "notebook",
  "audio",
  "video",
  "other",
] as const;
export type DeliverableKind = (typeof DELIVERABLE_KINDS)[number];

/**
 * Origine d'un livrable : `created` (fichier créé par l'outil `Write` pendant la tâche) ou
 * `declared` (déclaré par l'agent avec `declare_deliverable`, prioritaire).
 */
export const DELIVERABLE_ORIGINS = ["created", "declared"] as const;
export type DeliverableOrigin = (typeof DELIVERABLE_ORIGINS)[number];

/** Type d'un livrable déduit de son extension : sorte de rendu et type MIME à donner au contenu. */
export interface DeliverableType {
  readonly kind: DeliverableKind;
  readonly mime: string;
}

/** Code source : coloration syntaxique, contenu servi en texte brut. */
const CODE: DeliverableType = { kind: "code", mime: "text/plain" };

/**
 * Extension (minuscules, sans point) → type. Seule source du type ET du type MIME : le type n'est
 * pas transmis sur le fil et le contenu n'est jamais « reniflé ». Extension absente de la table :
 * `other`, `DEFAULT_DELIVERABLE_MIME`. Un SVG est une image (affiché en `<img>`, scripts inertes).
 */
export const DELIVERABLE_TYPES_BY_EXTENSION: Readonly<Record<string, DeliverableType>> = {
  html: { kind: "html", mime: "text/html" },
  htm: { kind: "html", mime: "text/html" },
  md: { kind: "markdown", mime: "text/markdown" },
  markdown: { kind: "markdown", mime: "text/markdown" },
  mmd: { kind: "mermaid", mime: "text/plain" },
  mermaid: { kind: "mermaid", mime: "text/plain" },
  png: { kind: "image", mime: "image/png" },
  jpg: { kind: "image", mime: "image/jpeg" },
  jpeg: { kind: "image", mime: "image/jpeg" },
  gif: { kind: "image", mime: "image/gif" },
  webp: { kind: "image", mime: "image/webp" },
  svg: { kind: "image", mime: "image/svg+xml" },
  csv: { kind: "csv", mime: "text/csv" },
  srt: { kind: "subtitles", mime: "text/plain" },
  vtt: { kind: "subtitles", mime: "text/vtt" },
  pdf: { kind: "pdf", mime: "application/pdf" },
  json: { kind: "json", mime: "application/json" },
  txt: { kind: "text", mime: "text/plain" },
  log: { kind: "text", mime: "text/plain" },
  docx: {
    kind: "document",
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  },
  xlsx: {
    kind: "spreadsheet",
    mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  },
  pptx: {
    kind: "presentation",
    mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  },
  ipynb: { kind: "notebook", mime: "application/x-ipynb+json" },
  mp3: { kind: "audio", mime: "audio/mpeg" },
  wav: { kind: "audio", mime: "audio/wav" },
  mp4: { kind: "video", mime: "video/mp4" },
  webm: { kind: "video", mime: "video/webm" },
  ts: CODE,
  tsx: CODE,
  js: CODE,
  jsx: CODE,
  mjs: CODE,
  cjs: CODE,
  css: { kind: "code", mime: "text/css" },
  scss: CODE,
  py: CODE,
  rb: CODE,
  go: CODE,
  rs: CODE,
  java: CODE,
  kt: CODE,
  swift: CODE,
  c: CODE,
  h: CODE,
  cpp: CODE,
  cs: CODE,
  php: CODE,
  sh: CODE,
  sql: CODE,
  yaml: CODE,
  yml: CODE,
  toml: CODE,
  xml: CODE,
};

/** Type MIME d'une extension inconnue (`other`). */
export const DEFAULT_DELIVERABLE_MIME = "application/octet-stream";

/**
 * Segments de chemin sensibles, à n'importe quelle profondeur (comparaison insensible à la casse) :
 * jamais livrable, jamais lu ni révélé par le bridge.
 */
export const SENSITIVE_PATH_SEGMENTS: readonly string[] = [
  ".git",
  ".ssh",
  ".gnupg",
  ".aws",
  ".kube",
  ".docker",
];

/**
 * Noms de fichiers sensibles (testés sur le dernier segment) : secrets d'environnement, clés et
 * certificats, clés SSH, fichiers d'identifiants. Jamais livrable, jamais lu ni révélé.
 */
export const SENSITIVE_FILE_PATTERNS: readonly RegExp[] = [
  /^\.env(\..*)?$/i,
  /\.(pem|key|p12|pfx|jks|keystore|kdbx)$/i,
  /^id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/i,
  /^\.(npmrc|netrc|pypirc|pgpass|htpasswd|git-credentials|envrc|terraformrc)$/i,
  /^credentials$/i,
  /\.tfstate(\..*)?$/i,
];

/** Nombre maximal de livrables remontés par tâche (`task.completed.deliverables`). */
export const MAX_DELIVERABLES_PER_TASK = 20;

/** Longueur maximale (en `String.length`) du chemin relatif d'un livrable. */
export const MAX_DELIVERABLE_PATH_LENGTH = 512;

/** Longueur maximale (en `String.length`) du titre d'un livrable. */
export const MAX_DELIVERABLE_TITLE_LENGTH = 120;

/** Taille maximale (octets) d'un livrable lu pour l'aperçu ; au-delà : `too_large`. */
export const MAX_DELIVERABLE_READ_BYTES = 20 * 1024 * 1024;

/**
 * Longueur maximale (en `String.length`) de `deliverable.chunk.data` (base64) : 256 Kio, soit
 * 196 608 octets du fichier par morceau, comme `browser.frame`.
 */
export const DELIVERABLE_CHUNK_DATA_LENGTH = 262_144;

/**
 * Mode de lecture d'un livrable (#153, `deliverable.read.mode`) : `raw` (octets du fichier, mode par
 * défaut) ou `compiled` (composant React compilé par le bridge en un bundle JavaScript autonome).
 */
export const DELIVERABLE_READ_MODES = ["raw", "compiled"] as const;
export type DeliverableReadMode = (typeof DELIVERABLE_READ_MODES)[number];

/**
 * Extensions (minuscules, sans point) qui acceptent la lecture `compiled`. Leur type reste `code` :
 * un `.tsx` n'est pas toujours un composant, l'onglet Code est le repli.
 */
export const REACT_COMPONENT_EXTENSIONS = ["jsx", "tsx"] as const;

/**
 * Seules importations admises dans un composant compilé (spécificateur exact), résolues vers les
 * copies embarquées par le bridge. Tout autre spécificateur, y compris relatif (le bridge ne lit que
 * le fichier demandé), absolu, `node:` ou URL, donne `unsupported_import`. Tailwind n'est pas une
 * importation : son CSS est généré localement depuis les classes du composant.
 */
export const REACT_COMPONENT_MODULES = [
  "react",
  "react/jsx-runtime",
  "react-dom",
  "react-dom/client",
  "lucide-react",
  "recharts",
] as const;
export type ReactComponentModule = (typeof REACT_COMPONENT_MODULES)[number];

/** Taille maximale (octets) de la source d'un composant à compiler ; au-delà : `too_large`. */
export const MAX_REACT_COMPONENT_SOURCE_BYTES = 1024 * 1024;

/**
 * Taille maximale (octets) du bundle compilé (React, bibliothèques et CSS compris) ; au-delà :
 * `too_large`. Inférieure à `MAX_DELIVERABLE_READ_BYTES` : le réassemblage des morceaux est le même.
 */
export const MAX_COMPILED_COMPONENT_BYTES = 5 * 1024 * 1024;

/** Longueur maximale (en `String.length`) de `deliverable.failed.message` (`compile_error`). */
export const MAX_COMPILE_ERROR_LENGTH = 500;

/**
 * Longueur maximale (en `String.length`) de `deliverable.failed.module` (`unsupported_import`) : la
 * longueur maximale d'un nom de paquet npm.
 */
export const MAX_IMPORT_SPECIFIER_LENGTH = 214;

/** Serveur MCP en processus du bridge qui fournit l'outil `declare_deliverable`. */
export const DELIVERABLE_MCP_SERVER_NAME = "open_space_deliverables";

/** Nom de l'outil de déclaration d'un livrable, dans `DELIVERABLE_MCP_SERVER_NAME`. */
export const DECLARE_DELIVERABLE_TOOL = "declare_deliverable";
