import {
  COMMAND_ARGUMENT_SEPARATOR,
  COMMAND_QUOTING_CHARACTERS,
  LOCAL_TOOL_HOSTS,
  MAX_TOOL_COMMAND_LENGTH,
  MAX_TOOL_ID_LENGTH,
  MAX_TOOL_URL_LENGTH,
  SECRET_IN_COMMAND,
  SECRET_PARAMETER_NAME,
  SHELL_METACHARACTERS,
  STDIO_PROGRAM_PATTERN,
  TOOL_CONTROL_CHARACTERS,
  TOOL_ID_PATTERN,
} from "@open-space/shared/domain";
import type { TypedCredential } from "../tools/credential";

// Brouillon de connecteur reçu du site (`connector.add`, NON fiable) et sa validation locale. Mêmes
// règles que le web (constantes du shared kernel), revérifiées ici : le bridge ne fait jamais
// confiance au serveur. Les messages de refus ne reprennent JAMAIS la valeur refusée (elle peut
// contenir un secret ou du texte hostile).

/** Brouillon validé : programme et arguments déjà découpés, adresse normalisée. */
export type ValidConnectorDraft =
  | { name: string; transport: "stdio"; program: string; args: string[] }
  | { name: string; transport: "http" | "sse"; url: string };

export type ConnectorDraftValidation =
  { ok: true; draft: ValidConnectorDraft } | { ok: false; message: string };

/**
 * Configuration d'un serveur MCP au format de `claude mcp add-json` : écrite dans la configuration
 * Claude Code de l'utilisateur. `env` et `headers` (secrets saisis sur l'ordinateur) ne passent que
 * par l'entrée standard de la CLI.
 */
export type McpServerConfiguration =
  | { type: "stdio"; command: string; args: string[]; env?: Record<string, string> }
  | { type: "http" | "sse"; url: string; headers?: Record<string, string> };

const refuse = (message: string): ConnectorDraftValidation => ({ ok: false, message });

function validateCommand(name: string, command: string): ConnectorDraftValidation {
  if (command.length > MAX_TOOL_COMMAND_LENGTH) return refuse("commande trop longue");
  if (SHELL_METACHARACTERS.test(command)) {
    return refuse("commande : métacaractère de shell refusé (aucun shell n'est utilisé)");
  }
  if (TOOL_CONTROL_CHARACTERS.test(command)) {
    return refuse("commande : caractère de contrôle refusé");
  }
  if (COMMAND_QUOTING_CHARACTERS.test(command)) {
    return refuse("commande : guillemets et barre oblique inverse refusés");
  }
  if (SECRET_IN_COMMAND.test(command)) {
    return refuse("commande : secret visible refusé (il se saisit sur l'ordinateur)");
  }
  const [program = "", ...args] = command.trim().split(COMMAND_ARGUMENT_SEPARATOR);
  if (!STDIO_PROGRAM_PATTERN.test(program)) {
    return refuse("commande : le programme doit être un nom nu (npx, uvx, node…)");
  }
  return { ok: true, draft: { name, transport: "stdio", program, args } };
}

/** Adresse distante validée : forme normalisée, ou motif de refus (jamais la valeur refusée). */
function validateUrl(
  name: string,
  transport: "http" | "sse",
  raw: string,
): ConnectorDraftValidation {
  if (raw.length > MAX_TOOL_URL_LENGTH) return refuse("adresse trop longue");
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
  return { ok: true, draft: { name, transport, url: url.href } };
}

/** Valide un brouillon NON fiable (forme, nom, commande ou adresse) avec les règles partagées. */
export function validateConnectorDraft(raw: unknown): ConnectorDraftValidation {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return refuse("connecteur mal formé");
  }
  const { name, transport, command, url } = raw as Record<string, unknown>;
  if (typeof name !== "string" || name.length > MAX_TOOL_ID_LENGTH || !TOOL_ID_PATTERN.test(name)) {
    return refuse("nom invalide (minuscules, chiffres et tirets)");
  }
  if (transport === "stdio") {
    return typeof command === "string"
      ? validateCommand(name, command)
      : refuse("commande absente");
  }
  if (transport === "http" || transport === "sse") {
    return typeof url === "string" ? validateUrl(name, transport, url) : refuse("adresse absente");
  }
  return refuse("transport inconnu");
}

/**
 * Configuration à passer à `claude mcp add-json`. Un identifiant saisi sur l'ordinateur n'est repris
 * que s'il correspond au transport (variables pour une commande, en-têtes pour un serveur distant).
 */
export function serverConfigurationOf(
  draft: ValidConnectorDraft,
  credential: TypedCredential | undefined,
): McpServerConfiguration {
  if (draft.transport === "stdio") {
    return {
      type: "stdio",
      command: draft.program,
      args: [...draft.args],
      ...(credential?.kind === "env" ? { env: { ...credential.env } } : {}),
    };
  }
  return {
    type: draft.transport,
    url: draft.url,
    ...(credential?.kind === "headers" ? { headers: { ...credential.headers } } : {}),
  };
}
