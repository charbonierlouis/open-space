/**
 * Outil résolu SUR CET ORDINATEUR : ce qui sera réellement lancé ou contacté. Sert à la forme
 * canonique (donc à l'empreinte) et à l'affichage de la demande de liaison.
 *  - `stdio` : programme en chemin absolu (résolu dans le `PATH`) et arguments déjà découpés ;
 *  - `remote` : URL normalisée ;
 *  - `plugin` : chemin réel (liens suivis) du dossier du plugin.
 */
export type ResolvedTool =
  | { kind: "stdio"; program: string; args: readonly string[] }
  | { kind: "remote"; transport: "http" | "sse"; url: string }
  | { kind: "plugin"; realPath: string };

/** Version de la forme canonique : la changer invalide toutes les autorisations existantes. */
const CANONICAL_VERSION = "open-space/tool/v1";

/**
 * Forme canonique d'un outil résolu : un tableau JSON (les champs sont des éléments séparés, donc
 * sans ambiguïté de découpage). Le SHA-256 de cette chaîne (port `Hasher`) est l'empreinte.
 */
export function canonicalForm(tool: ResolvedTool): string {
  switch (tool.kind) {
    case "stdio":
      return JSON.stringify([CANONICAL_VERSION, "connector", "stdio", tool.program, tool.args]);
    case "remote":
      return JSON.stringify([CANONICAL_VERSION, "connector", tool.transport, tool.url]);
    case "plugin":
      return JSON.stringify([CANONICAL_VERSION, "plugin", tool.realPath]);
  }
}

/** Empreinte abrégée pour l'affichage (la comparaison se fait toujours sur l'empreinte entière). */
export function shortFingerprint(fingerprint: string): string {
  return fingerprint.slice(0, 12);
}
