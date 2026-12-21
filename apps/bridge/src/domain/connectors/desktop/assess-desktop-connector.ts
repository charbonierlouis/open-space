import { TOOL_CONTROL_CHARACTERS } from "@open-space/shared/domain";
import { isReservedMcpServerName, normalizeMcpServerName } from "../mcp-server-name";
import { cleanDiscoveredUrl } from "../url-cleaning";
import { desktopConnectorNameOf } from "./desktop-connector-name";
import type { DesktopDeclaration, DesktopTransport } from "./parse-desktop-config";

export type DesktopRefusal =
  | "already_in_claude_code"
  | "duplicate_name"
  | "unsupported_transport"
  | "invalid_name"
  | "invalid_command"
  | "invalid_url";

/** Programme à lancer : chemin absolu (existence vérifiée à l'import) ou nom nu (à résoudre). */
export interface DesktopProgram {
  kind: "absolute" | "bare";
  command: string;
}

/**
 * Commande à lancer, arguments repris tels quels : jamais de shell. Pour un `.cmd` / `.bat`, la
 * commande est `cmd` (nom nu, à résoudre) et `script` garde la cible, avec son propre `kind`.
 */
export interface DesktopLaunch extends DesktopProgram {
  args: string[];
  script?: DesktopProgram;
}

export type DesktopAssessment =
  | {
      importable: true;
      proposedName: string;
      transport: Exclude<DesktopTransport, "unsupported">;
      launch?: DesktopLaunch;
      url?: string;
    }
  | { importable: false; reason: DesktopRefusal; proposedName: string | null };

/** Chemin absolu : `C:\` ou `C:/`, ou `/` ; jamais UNC (`\\`, `//`, `\\?\`). */
const ABSOLUTE_PATH = /^(?:[A-Za-z]:[\\/]|\/(?![\\/]))/;
const SCRIPT_WINDOWS = /\.(?:cmd|bat)$/i;
/** Métacaractères de `cmd.exe` : un argument qui en contient est refusé pour un `.cmd` / `.bat`. */
const CMD_META = /[&|<>^%"]/;

/** Dernier segment d'un chemin (séparateurs Windows et POSIX). */
export function lastPathSegment(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

/**
 * Lancement d'un `.cmd` / `.bat` Windows : `cmd /c <programme> <args>`. `resolvedProgram` est le
 * programme tel que résolu (chemin absolu) ou écrit (nom nu) ; refusé (`undefined`) si lui ou un
 * argument contient un métacaractère de `cmd.exe`.
 */
export function windowsScriptLaunchOf(
  resolvedProgram: string,
  args: readonly string[],
): DesktopLaunch | undefined {
  if ([resolvedProgram, ...args].some((a) => CMD_META.test(a))) return undefined;
  return {
    kind: "bare",
    command: "cmd",
    args: ["/c", resolvedProgram, ...args],
    script: {
      kind: ABSOLUTE_PATH.test(resolvedProgram) ? "absolute" : "bare",
      command: resolvedProgram,
    },
  };
}

function launchOf(command: unknown, args: unknown): DesktopLaunch | undefined {
  if (typeof command !== "string" || command.trim() === "") return undefined;
  if (TOOL_CONTROL_CHARACTERS.test(command)) return undefined;
  if (!Array.isArray(args) || !args.every((a): a is string => typeof a === "string")) {
    return undefined;
  }
  if (args.some((a) => TOOL_CONTROL_CHARACTERS.test(a))) return undefined;
  const absolute = ABSOLUTE_PATH.test(command);
  // Ni UNC, ni relatif au lecteur (`C:foo`), ni relatif avec séparateur.
  if (!absolute && /[\\/:]/.test(command)) return undefined;
  if (SCRIPT_WINDOWS.test(command)) return windowsScriptLaunchOf(command, args);
  return { kind: absolute ? "absolute" : "bare", command, args };
}

const RESERVED_PROPOSED = /^open-space(?:-|$)/;

/**
 * Un serveur de Claude Desktop peut-il être importé dans Claude Code ? Importable avec le nom proposé
 * et la manière de le lancer (ou l'adresse nettoyée), ou refusé avec son motif. `existingNames` : noms
 * des connecteurs déjà connus de Claude Code (toutes portées), comparés normalisés, sans casse.
 */
export function assessDesktopConnector(
  declaration: DesktopDeclaration,
  existingNames: readonly string[],
): DesktopAssessment {
  const candidate = desktopConnectorNameOf(declaration.name);
  const validName =
    candidate !== "" &&
    !RESERVED_PROPOSED.test(candidate) &&
    !isReservedMcpServerName(candidate) &&
    !isReservedMcpServerName(declaration.name);
  const proposedName = validName ? candidate : null;
  const refuse = (reason: DesktopRefusal): DesktopAssessment => ({
    importable: false,
    reason,
    proposedName,
  });
  if (declaration.transport === "unsupported") return refuse("unsupported_transport");
  if (proposedName === null) return refuse("invalid_name");
  const key = (name: string) => normalizeMcpServerName(name).toLowerCase();
  const known = new Set(existingNames.map(key));
  if (known.has(key(declaration.name)) || known.has(key(proposedName))) {
    return refuse("already_in_claude_code");
  }
  if (declaration.transport === "stdio") {
    const launch = launchOf(declaration.command, declaration.args);
    if (!launch) return refuse("invalid_command");
    return { importable: true, proposedName, transport: "stdio", launch };
  }
  const cleaned =
    typeof declaration.url === "string" ? cleanDiscoveredUrl(declaration.url) : undefined;
  if (!cleaned?.ok) return refuse("invalid_url");
  return { importable: true, proposedName, transport: declaration.transport, url: cleaned.url };
}
