import {
  COMMAND_ARGUMENT_SEPARATOR,
  COMMAND_QUOTING_CHARACTERS,
  LOCAL_TOOL_HOSTS,
  MAX_TOOL_COMMAND_LENGTH,
  MAX_TOOL_URL_LENGTH,
  SECRET_IN_COMMAND,
  SECRET_PARAMETER_NAME,
  SHELL_METACHARACTERS,
  STDIO_PROGRAM_PATTERN,
  TOOL_CONTROL_CHARACTERS,
} from "@open-space/shared/domain";
import { invalid, type OrganisationError } from "./errors";
import { ok, type Result } from "./result";

// Règles de validation de la commande et de l'adresse d'un connecteur à ajouter à Claude Code (#290),
// celles du shared kernel (`tools.ts`) que le bridge applique à l'identique. Aucun secret n'est admis.

const field = (name: string, message: string) => invalid(name, message);

/**
 * Limite assumée : un secret placé dans le CHEMIN de l'URL (`/mcp/abc123`) est indétectable (rien ne
 * le distingue d'un segment ordinaire) ; seuls les identifiants, la query et le fragment sont vérifiés.
 */

export function validateConnectorCommand(raw: string): Result<string, OrganisationError> {
  const command = raw.trim();
  if (
    command === "" ||
    command.length > MAX_TOOL_COMMAND_LENGTH ||
    TOOL_CONTROL_CHARACTERS.test(command)
  ) {
    return field(
      "command",
      `La commande doit tenir sur une ligne, de 1 à ${MAX_TOOL_COMMAND_LENGTH} caractères.`,
    );
  }
  if (SHELL_METACHARACTERS.test(command)) {
    return field(
      "command",
      "La commande ne doit contenir aucun caractère de shell (; | & $ ` < >) : c'est un programme et ses arguments.",
    );
  }
  if (SECRET_IN_COMMAND.test(command)) {
    return field(
      "command",
      "La commande ne doit contenir aucun secret (jeton, clé, mot de passe) : ils restent sur votre ordinateur.",
    );
  }
  if (COMMAND_QUOTING_CHARACTERS.test(command)) {
    return field(
      "command",
      "La commande ne doit contenir ni guillemet ni barre oblique inverse (\" ' \\) : les arguments sont séparés par des espaces, sans regroupement.",
    );
  }
  const [program = ""] = command.split(COMMAND_ARGUMENT_SEPARATOR);
  if (!STDIO_PROGRAM_PATTERN.test(program)) {
    return field(
      "command",
      "La commande doit commencer par un nom de programme (npx, uvx, docker, node…), sans chemin ni option : le bridge le cherche sur votre ordinateur.",
    );
  }
  return ok(command);
}

export function validateConnectorUrl(raw: string): Result<string, OrganisationError> {
  const refusal = (message: string) => field("url", message);
  const text = raw.trim();
  if (text.length > MAX_TOOL_URL_LENGTH)
    return refusal(`L'URL ne doit pas dépasser ${MAX_TOOL_URL_LENGTH} caractères.`);
  // `new URL()` retire en silence tabulations et retours à la ligne : l'adresse contactée
  // différerait du texte affiché. Aucun blanc ni caractère de contrôle n'est toléré.
  if (/[\u0000-\u001f\u007f\s]/.test(text)) return refusal("URL invalide.");
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return refusal("URL invalide.");
  }
  if (url.hostname === "") return refusal("URL invalide.");
  const secure = url.protocol === "https:";
  const local = url.protocol === "http:" && LOCAL_TOOL_HOSTS.includes(url.hostname);
  if (!secure && !local) {
    return refusal("L'URL doit être en https (ou en http vers 127.0.0.1 ou localhost).");
  }
  // Un fragment n'est jamais envoyé au serveur : il ne sert qu'à porter un jeton (`#access_token=…`).
  if (url.hash !== "") return refusal("L'URL ne doit pas contenir de fragment (#…).");
  if (url.username !== "" || url.password !== "") {
    return refusal("L'URL ne doit contenir aucun identifiant.");
  }
  for (const name of url.searchParams.keys()) {
    if (SECRET_PARAMETER_NAME.test(name)) {
      return refusal("L'URL ne doit contenir aucun secret (jeton, clé) dans ses paramètres.");
    }
  }
  return ok(text);
}
