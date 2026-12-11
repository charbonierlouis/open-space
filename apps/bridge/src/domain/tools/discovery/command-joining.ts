import {
  COMMAND_QUOTING_CHARACTERS,
  MAX_TOOL_COMMAND_LENGTH,
  SECRET_IN_COMMAND,
  SECRET_PARAMETER_NAME,
  SHELL_METACHARACTERS,
  STDIO_PROGRAM_PATTERN,
  TOOL_CONTROL_CHARACTERS,
  type DiscoveryRefusal,
} from "@open-space/shared/domain";

export type JoinedCommand =
  | { ok: true; command: string }
  | {
      ok: false;
      refusal: Extract<
        DiscoveryRefusal,
        | "secret_in_args"
        | "shell_metacharacter"
        | "unsupported_argument"
        | "unsupported_program"
        | "too_long"
      >;
    };

/** Adresse placée dans un argument (`mcp-remote https://hote/mcp?api_key=…`, `--url=https://…`). */
const URL_IN_ARGUMENT = /[a-z][a-z0-9+.-]*:\/\/[^\s"']+/gi;

/** Une adresse d'argument qui porte un secret : identifiants, fragment ou paramètre nommé comme un secret. */
function hasSecretUrl(argument: string): boolean {
  for (const candidate of argument.match(URL_IN_ARGUMENT) ?? []) {
    let url: URL;
    try {
      url = new URL(candidate);
    } catch {
      continue;
    }
    if (url.username !== "" || url.password !== "" || url.hash !== "") return true;
    for (const name of url.searchParams.keys()) {
      if (SECRET_PARAMETER_NAME.test(name)) return true;
    }
  }
  return false;
}

/** Argument qui ne survivrait pas au découpage sur les espaces (vide, espace, guillemet, contrôle). */
function isUnrepresentable(argument: string): boolean {
  return (
    argument === "" ||
    /\s/.test(argument) ||
    TOOL_CONTROL_CHARACTERS.test(argument) ||
    COMMAND_QUOTING_CHARACTERS.test(argument)
  );
}

/**
 * Réunit `command` et `args` d'une déclaration en la chaîne `command` d'une référence `stdio`, avec
 * les règles partagées (`shared/domain/tools.ts`). Ordre des refus : secret visible, métacaractère
 * de shell (dont `${VAR}`, jamais remplacée), programme qui n'est pas un nom nu, argument impossible à
 * représenter, longueur. Le motif ne reprend jamais la valeur refusée.
 */
export function joinCommand(command: string, args: readonly string[]): JoinedCommand {
  const parts = [command, ...args];
  const joined = parts.join(" ");
  if (SECRET_IN_COMMAND.test(joined) || parts.some(hasSecretUrl)) {
    return { ok: false, refusal: "secret_in_args" };
  }
  if (SHELL_METACHARACTERS.test(joined)) return { ok: false, refusal: "shell_metacharacter" };
  if (!STDIO_PROGRAM_PATTERN.test(command)) return { ok: false, refusal: "unsupported_program" };
  if (args.some(isUnrepresentable)) return { ok: false, refusal: "unsupported_argument" };
  if (joined.length > MAX_TOOL_COMMAND_LENGTH) return { ok: false, refusal: "too_long" };
  return { ok: true, command: joined };
}
