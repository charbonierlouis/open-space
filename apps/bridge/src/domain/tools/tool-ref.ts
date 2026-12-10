import {
  ABSOLUTE_TOOL_PATH_PATTERN,
  BROWSER_TOOL_ID,
  COMMAND_ARGUMENT_SEPARATOR,
  COMMAND_QUOTING_CHARACTERS,
  LOCAL_TOOL_HOSTS,
  MAX_TOOL_COMMAND_LENGTH,
  MAX_TOOL_ID_LENGTH,
  MAX_TOOL_NAME_LENGTH,
  MAX_TOOL_PATH_LENGTH,
  MAX_TOOL_URL_LENGTH,
  PARENT_PATH_SEGMENT,
  SECRET_IN_COMMAND,
  SECRET_PARAMETER_NAME,
  SHELL_METACHARACTERS,
  STDIO_PROGRAM_PATTERN,
  TOOL_CONTROL_CHARACTERS,
  TOOL_ID_PATTERN,
  TOOL_PATH_SEPARATOR,
} from "@open-space/shared/domain";

// Contexte « Liaison des outils » : référence d'outil reçue du web (NON fiable) et sa validation
// locale. Mêmes règles que le catalogue du web (constantes du shared kernel), revérifiées ici : le
// bridge ne fait jamais confiance au serveur. Les messages de refus ne reprennent JAMAIS la valeur
// refusée (elle peut contenir un secret ou du texte hostile).

/** Référence d'outil, en termes du domaine (le DTO `SessionToolRef` en est la forme de transport). */
export type ToolRef =
  | { kind: "connector"; id: string; name: string; transport: "stdio"; command: string }
  | { kind: "connector"; id: string; name: string; transport: "http" | "sse"; url: string }
  | { kind: "plugin"; id: string; name: string; path: string }
  | { kind: "browser"; id: string; name: string };

/** Référence validée localement : commande déjà découpée, URL normalisée, chemin en segments. */
export type ValidTool =
  | { kind: "stdio"; id: string; name: string; program: string; args: string[] }
  | { kind: "remote"; id: string; name: string; transport: "http" | "sse"; url: string }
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

function validateCommand(id: string, name: string, command: string): ToolValidation {
  if (typeof command !== "string" || command.length > MAX_TOOL_COMMAND_LENGTH) {
    return refuse("commande trop longue");
  }
  if (SHELL_METACHARACTERS.test(command)) {
    return refuse("commande : métacaractère de shell refusé (aucun shell n'est utilisé)");
  }
  if (TOOL_CONTROL_CHARACTERS.test(command))
    return refuse("commande : caractère de contrôle refusé");
  if (COMMAND_QUOTING_CHARACTERS.test(command)) {
    return refuse("commande : guillemets et barre oblique inverse refusés");
  }
  if (SECRET_IN_COMMAND.test(command)) {
    return refuse("commande : secret visible refusé (il se saisit dans le terminal du bridge)");
  }
  const [program = "", ...args] = command.trim().split(COMMAND_ARGUMENT_SEPARATOR);
  if (!STDIO_PROGRAM_PATTERN.test(program)) {
    return refuse("commande : le programme doit être un nom nu (npx, uvx, node…)");
  }
  return { ok: true, tool: { kind: "stdio", id, name, program, args } };
}

function validateUrl(
  id: string,
  name: string,
  transport: "http" | "sse",
  raw: string,
): ToolValidation {
  if (typeof raw !== "string" || raw.length > MAX_TOOL_URL_LENGTH) {
    return refuse("adresse trop longue");
  }
  if (TOOL_CONTROL_CHARACTERS.test(raw)) return refuse("adresse : caractère de contrôle refusé");
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return refuse("adresse (URL) invalide");
  }
  const local = url.protocol === "http:" && LOCAL_TOOL_HOSTS.includes(url.hostname);
  if (url.hostname === "" || (url.protocol !== "https:" && !local)) {
    return refuse("adresse : https exigé (http seulement vers cet ordinateur)");
  }
  if (url.username !== "" || url.password !== "") {
    return refuse("adresse : identifiants dans l'URL refusés");
  }
  // Fragment vide (`https://x/#`) accepté, comme dans le web : il ne porte aucun jeton.
  if (url.hash !== "") return refuse("adresse : fragment refusé");
  for (const key of url.searchParams.keys()) {
    if (SECRET_PARAMETER_NAME.test(key)) {
      return refuse("adresse : paramètre nommé comme un secret refusé");
    }
  }
  return { ok: true, tool: { kind: "remote", id, name, transport, url: url.href } };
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
    case "connector":
      return ref.transport === "stdio"
        ? validateCommand(ref.id, name, ref.command)
        : validateUrl(ref.id, name, ref.transport, ref.url);
  }
}
