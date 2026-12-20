/**
 * Outil résolu SUR CET ORDINATEUR : ce qui sera réellement chargé. Sert à la forme canonique (donc à
 * l'empreinte) et à l'affichage de la demande de liaison. Depuis #290, seul le plugin se relie : son
 * chemin réel (liens suivis) est celui du dossier du plugin.
 */
export type ResolvedTool = { kind: "plugin"; realPath: string };

/** Version de la forme canonique : la changer invalide toutes les autorisations existantes. */
const CANONICAL_VERSION = "open-space/tool/v1";

/**
 * Forme canonique d'un outil résolu : un tableau JSON (les champs sont des éléments séparés, donc
 * sans ambiguïté de découpage). Le SHA-256 de cette chaîne (port `Hasher`) est l'empreinte.
 */
export function canonicalForm(tool: ResolvedTool): string {
  return JSON.stringify([CANONICAL_VERSION, "plugin", tool.realPath]);
}

/** Empreinte abrégée pour l'affichage (la comparaison se fait toujours sur l'empreinte entière). */
export function shortFingerprint(fingerprint: string): string {
  return fingerprint.slice(0, 12);
}
