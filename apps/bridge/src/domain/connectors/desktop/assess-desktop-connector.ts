import { TOOL_CONTROL_CHARACTERS, isInternalMcpServerName } from "@open-space/shared/domain";
import { isReservedMcpServerName, normalizeMcpServerName } from "../mcp-server-name";
import { cleanDiscoveredUrl } from "../url-cleaning";
import { desktopConnectorNameOf } from "./desktop-connector-name";
import type { DesktopDeclaration, DesktopTransport } from "./parse-desktop-config";

export type DesktopRefusal =
  | "already_in_claude_code"
  | "unsupported_transport"
  | "invalid_name"
  | "invalid_command"
  | "invalid_url";

/**
 * Commande à lancer : `absolute` (chemin absolu, existence vérifiée à l'import) ou `bare` (nom nu,
 * à résoudre par `ProgramResolver`). Les arguments sont repris tels quels : jamais de shell.
 */
export interface DesktopLaunch {
  kind: "absolute" | "bare";
  command: string;
  args: string[];
}

export type DesktopAssessment =
  | {
      importable: true;
      proposedName: string;
      transport: Exclude<DesktopTransport, "unsupported">;
      launch?: DesktopLaunch;
      url?: string;
    }
  | { importable: false; reason: DesktopRefusal };

const refuse = (reason: DesktopRefusal): DesktopAssessment => ({ importable: false, reason });

const ABSOLUTE_PATH = /^(?:[A-Za-z]:[\\/]|\\\\|\/)/;
const SCRIPT_WINDOWS = /\.(?:cmd|bat)$/i;
/** Métacaractères de `cmd.exe` : un argument qui en contient est refusé pour un `.cmd` / `.bat`. */
const CMD_META = /[&|<>^%"]/;

/** Dernier segment d'un chemin (séparateurs Windows et POSIX). */
export function lastPathSegment(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

function launchOf(command: unknown, args: unknown): DesktopLaunch | undefined {
  if (typeof command !== "string" || command.trim() === "") return undefined;
  if (TOOL_CONTROL_CHARACTERS.test(command)) return undefined;
  if (!Array.isArray(args) || !args.every((a): a is string => typeof a === "string")) {
    return undefined;
  }
  if (args.some((a) => TOOL_CONTROL_CHARACTERS.test(a))) return undefined;
  const absolute = ABSOLUTE_PATH.test(command);
  if (!absolute && /[\\/]/.test(command)) return undefined;
  if (SCRIPT_WINDOWS.test(command)) {
    if ([command, ...args].some((a) => CMD_META.test(a))) return undefined;
    // `cmd /c <programme> <args>` : les arguments restent séparés, jamais concaténés.
    return { kind: "absolute", command: "cmd", args: ["/c", command, ...args] };
  }
  return { kind: absolute ? "absolute" : "bare", command, args };
}

/**
 * Un serveur de Claude Desktop peut-il être importé dans Claude Code ? Importable avec le nom proposé
 * et la manière de le lancer (ou l'adresse nettoyée), ou refusé avec son motif. `existingNames` : noms
 * des connecteurs déjà connus de Claude Code (toutes portées), comparés une fois normalisés.
 */
export function assessDesktopConnector(
  declaration: DesktopDeclaration,
  existingNames: readonly string[],
): DesktopAssessment {
  if (declaration.transport === "unsupported") return refuse("unsupported_transport");
  const proposedName = desktopConnectorNameOf(declaration.name);
  if (
    proposedName === "" ||
    isInternalMcpServerName(normalizeMcpServerName(proposedName)) ||
    isReservedMcpServerName(declaration.name)
  ) {
    return refuse("invalid_name");
  }
  const known = new Set(existingNames.map(normalizeMcpServerName));
  if (
    known.has(normalizeMcpServerName(declaration.name)) ||
    known.has(normalizeMcpServerName(proposedName))
  ) {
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
