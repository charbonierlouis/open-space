import { DELIVERABLE_TYPES_BY_EXTENSION } from "@open-space/shared/domain";

/** Extension → langage de highlight.js (ensemble « common »). */
const LANGUAGE_BY_EXTENSION: Readonly<Record<string, string>> = {
  ts: "typescript",
  tsx: "typescript",
  js: "javascript",
  jsx: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  css: "css",
  scss: "scss",
  py: "python",
  rb: "ruby",
  go: "go",
  rs: "rust",
  java: "java",
  kt: "kotlin",
  swift: "swift",
  c: "c",
  h: "c",
  cpp: "cpp",
  cs: "csharp",
  php: "php",
  sh: "bash",
  sql: "sql",
  yaml: "yaml",
  yml: "yaml",
  toml: "ini",
  xml: "xml",
  json: "json",
  html: "xml",
  htm: "xml",
  md: "markdown",
};

/** Au-delà de ce nombre de caractères, le code est affiché sans coloration (réactivité). */
export const MAX_HIGHLIGHT_LENGTH = 200_000;

/** Langage de coloration d'après l'extension, `null` si on n'en connaît pas. */
export function languageOf(path: string): string | null {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return null;
  const extension = name.slice(dot + 1).toLowerCase();
  // `DELIVERABLE_TYPES_BY_EXTENSION` : seules les extensions de la table partagée sont colorées.
  if (!Object.hasOwn(DELIVERABLE_TYPES_BY_EXTENSION, extension)) return null;
  return Object.hasOwn(LANGUAGE_BY_EXTENSION, extension)
    ? (LANGUAGE_BY_EXTENSION[extension] ?? null)
    : null;
}

const ESCAPES: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export const escapeHtml = (text: string): string =>
  text.replace(/[&<>"']/g, (c) => ESCAPES[c] ?? c);

/**
 * HTML du code coloré par highlight.js (chargé à la demande), échappé : seul le balisage `<span
 * class="hljs-…">` de la bibliothèque s'y ajoute. Sans langage connu, ou si le fichier est trop
 * gros : texte simplement échappé.
 */
export async function highlightCode(code: string, language: string | null): Promise<string> {
  if (language === null || code.length > MAX_HIGHLIGHT_LENGTH) return escapeHtml(code);
  const { default: hljs } = await import("highlight.js/lib/common");
  if (!hljs.getLanguage(language)) return escapeHtml(code);
  return hljs.highlight(code, { language, ignoreIllegals: true }).value;
}
