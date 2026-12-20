import {
  ABSOLUTE_TOOL_PATH_PATTERN,
  BROWSER_TOOL_ID,
  MAX_TOOL_ID_LENGTH,
  MAX_TOOL_NAME_LENGTH,
  MAX_TOOL_PATH_LENGTH,
  PARENT_PATH_SEGMENT,
  TOOL_CONTROL_CHARACTERS,
  TOOL_ID_PATTERN,
  TOOL_PATH_SEPARATOR,
} from "@open-space/shared/domain";

// Contexte « Liaison des outils » : référence d'outil reçue du web (NON fiable) et sa validation
// locale. Depuis #290, seuls le plugin et le navigateur se relient ; les connecteurs viennent de
// Claude Code (`domain/connectors`). Mêmes règles que le catalogue du web (constantes du shared
// kernel), revérifiées ici : le bridge ne fait jamais confiance au serveur. Les messages de refus ne
// reprennent JAMAIS la valeur refusée (elle peut contenir du texte hostile).

/** Référence d'outil, en termes du domaine (le DTO `SessionToolRef` en est la forme de transport). */
export type ToolRef =
  | { kind: "plugin"; id: string; name: string; path: string }
  | { kind: "browser"; id: string; name: string };

/** Référence validée localement : chemin en segments. */
export type ValidTool =
  | { kind: "plugin"; id: string; name: string; segments: string[] }
  | { kind: "browser"; id: string; name: string };

export type ToolValidation = { ok: true; tool: ValidTool } | { ok: false; message: string };

const refuse = (message: string): ToolValidation => ({ ok: false, message });

function checkIdentity(ref: ToolRef): string | null {
  if (typeof ref.id !== "string" || !TOOL_ID_PATTERN.test(ref.id)) {
    return "identifiant invalide (minuscules, chiffres et tirets)";
  }
  if (ref.id.length > MAX_TOOL_ID_LENGTH) return "identifiant trop long";
  if (ref.kind === "browser" ? ref.id !== BROWSER_TOOL_ID : ref.id === BROWSER_TOOL_ID) {
    return "identifiant « browser » réservé au navigateur";
  }
  return null;
}

function checkName(name: string): string | null {
  if (typeof name !== "string" || name.trim() === "") return "nom vide";
  if (name.trim().length > MAX_TOOL_NAME_LENGTH) return "nom trop long";
  if (TOOL_CONTROL_CHARACTERS.test(name)) return "nom : caractère de contrôle refusé";
  return null;
}

function validatePath(id: string, name: string, raw: string): ToolValidation {
  if (typeof raw !== "string" || raw.length > MAX_TOOL_PATH_LENGTH) {
    return refuse("chemin du plugin trop long");
  }
  // Rogné avant d'être jugé, comme dans le web (règles partagées : `shared/domain/tools.ts`).
  const path = raw.trim();
  if (TOOL_CONTROL_CHARACTERS.test(path)) return refuse("chemin du plugin : caractère de contrôle");
  if (ABSOLUTE_TOOL_PATH_PATTERN.test(path)) {
    return refuse("chemin du plugin : relatif au dossier des plugins exigé");
  }
  const parts = path.split(TOOL_PATH_SEPARATOR);
  if (parts.includes(PARENT_PATH_SEGMENT))
    return refuse("chemin du plugin : segment « .. » refusé");
  const segments = parts.map((part) => part.trim()).filter((part) => part !== "" && part !== ".");
  if (segments.length === 0) return refuse("chemin du plugin vide");
  return { ok: true, tool: { kind: "plugin", id, name, segments } };
}

/** Valide une référence reçue (forme déjà vérifiée par l'interface) avec les règles partagées. */
export function validateToolRef(ref: ToolRef): ToolValidation {
  const problem = checkIdentity(ref) ?? checkName(ref.name);
  if (problem) return refuse(problem);
  const name = ref.name.trim();
  switch (ref.kind) {
    case "browser":
      return { ok: true, tool: { kind: "browser", id: ref.id, name } };
    case "plugin":
      return validatePath(ref.id, name, ref.path);
  }
}
