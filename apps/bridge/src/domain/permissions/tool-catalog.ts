/**
 * Outils de fichiers confinés au dossier de travail de la session, avec les champs d'`input` qui
 * contiennent un chemin. `optional` : champ absent = dossier de travail (Glob/Grep/LS).
 */
const FILE_TOOL_PATH_FIELDS: Record<string, { fields: string[]; optional: boolean }> = {
  Read: { fields: ["file_path"], optional: false },
  Write: { fields: ["file_path"], optional: false },
  Edit: { fields: ["file_path"], optional: false },
  MultiEdit: { fields: ["file_path"], optional: false },
  NotebookEdit: { fields: ["notebook_path"], optional: false },
  Glob: { fields: ["path"], optional: true },
  Grep: { fields: ["path"], optional: true },
  LS: { fields: ["path"], optional: true },
};

/** Outils qui écrivent dans un fichier. */
const WRITE_TOOLS = new Set(["Write", "Edit", "MultiEdit", "NotebookEdit"]);

/** Outils interactifs inutilisables : la session n'a pas d'interface pour y répondre. */
const INTERACTIVE_TOOLS = new Set(["AskUserQuestion", "EnterPlanMode", "ExitPlanMode"]);

export const isInteractiveTool = (toolName: string): boolean => INTERACTIVE_TOOLS.has(toolName);
export const isWriteTool = (toolName: string): boolean => WRITE_TOOLS.has(toolName);

/** Un champ chemin d'un outil fichier : valeur textuelle exploitable, ou invalide (refusée d'office). */
export type FileToolEntry = { kind: "path"; value: string } | { kind: "invalid" };

export interface FileToolTargets {
  /** Champs chemin renseignés, dans l'ordre du catalogue. */
  entries: FileToolEntry[];
  /** Aucun chemin renseigné alors que l'outil en exige un. */
  missingRequired: boolean;
}

const asRecord = (input: unknown): Record<string, unknown> =>
  typeof input === "object" && input !== null ? (input as Record<string, unknown>) : {};

/**
 * Chemins visés par un outil fichier (`null` si l'outil n'est pas un outil fichier). Un champ non
 * textuel ou commençant par `~` est `invalid` : `~` est développé en dossier personnel par les
 * outils de Claude Code (sinon `~/.bashrc` serait vu comme `<cwd>/~/.bashrc`).
 */
export function fileToolTargets(toolName: string, input: unknown): FileToolTargets | null {
  const spec = FILE_TOOL_PATH_FIELDS[toolName];
  if (!spec) return null;
  const record = asRecord(input);
  const entries: FileToolEntry[] = [];
  for (const field of spec.fields) {
    const value = record[field];
    if (value === undefined || value === null || value === "") continue;
    if (typeof value !== "string" || value.startsWith("~")) entries.push({ kind: "invalid" });
    else entries.push({ kind: "path", value });
  }
  return { entries, missingRequired: entries.length === 0 && !spec.optional };
}

/** Chemins non vides qu'un outil d'écriture vise (vide pour tout autre outil ou entrée). */
export function writtenPaths(toolName: string, input: unknown): string[] {
  const spec = FILE_TOOL_PATH_FIELDS[toolName];
  if (!isWriteTool(toolName) || !spec || typeof input !== "object" || input === null) return [];
  const record = input as Record<string, unknown>;
  return spec.fields.flatMap((field) => {
    const value = record[field];
    return typeof value === "string" && value !== "" ? [value] : [];
  });
}

/**
 * Toute occurrence de `..` est refusée, y compris dans une alternative entre accolades
 * (`{../..,x}/*`) que le moteur de glob développerait en remontée de dossier ; `~` aussi.
 */
export function globHasParentReference(pattern: string): boolean {
  return pattern.includes("..") || pattern.startsWith("~");
}

/** Partie statique d'un chemin de glob, avant le premier joker. */
export function globStaticPrefix(base: string): string {
  return base.split(/[*?[{]/)[0] ?? base;
}
