import {
  ABSOLUTE_TOOL_PATH_PATTERN,
  MAX_DISCOVERED_SECRET_COUNT,
  MAX_PLUGIN_VERSION_LENGTH,
  MAX_TOOL_NAME_LENGTH,
  MAX_TOOL_PATH_LENGTH,
  PARENT_PATH_SEGMENT,
  TOOL_TRANSPORTS,
  type DiscoveryRefusal,
  type ToolTransport,
} from "@open-space/shared/domain";
import { neutralizeControlCharacters } from "../../text/neutralize";
import { joinCommand } from "./command-joining";
import type { PluginInstall, ServerDeclaration } from "./server-declaration";
import { cleanDiscoveredUrl } from "./url-cleaning";

// Candidat à l'import : une déclaration brute transformée en RÉFÉRENCE sans secret (ce que le site
// peut proposer) et en secrets mis à part (ce qui reste sur l'ordinateur). Les messages de refus ne
// reprennent jamais la valeur refusée.

/** Référence proposée, sans identifiant (l'identifiant suggéré est choisi à l'assemblage de la liste). */
export type CandidateRef =
  | { kind: "connector"; name: string; transport: "stdio"; command: string }
  | { kind: "connector"; name: string; transport: "http" | "sse"; url: string }
  | { kind: "plugin"; name: string; path: string };

/** Secrets d'une déclaration : valeurs de `env` (commande locale) et de `headers` (serveur distant). */
export interface ToolSecrets {
  env: Record<string, string>;
  headers: Record<string, string>;
}

interface CandidateCommon {
  /** Clé de doublon (jamais envoyée) : même URL nettoyée, même commande ou même chemin de plugin. */
  key: string;
  /** Nombre de secrets laissés sur l'ordinateur (plafonné à `MAX_DISCOVERED_SECRET_COUNT`). */
  secretCount: number;
  secrets: ToolSecrets;
  /** Plugin seulement : `nom@marketplace` et version. */
  plugin?: string;
  pluginVersion?: string;
}

export type ImportCandidate =
  | (CandidateCommon & { importable: true; ref: CandidateRef })
  | (CandidateCommon & {
      importable: false;
      refusal: DiscoveryRefusal;
      kind: "connector" | "plugin";
      name: string;
      transport?: ToolTransport;
    });

const NO_SECRETS: ToolSecrets = { env: {}, headers: {} };
/** Nom affiché quand celui de la déclaration est vide. */
const FALLBACK_NAME = "serveur";

/** Nom affiché : rogné, neutralisé, coupé à `MAX_TOOL_NAME_LENGTH` ; jamais vide. */
function displayName(raw: string): string {
  const name = neutralizeControlCharacters(raw.trim()).slice(0, MAX_TOOL_NAME_LENGTH);
  return name === "" ? FALLBACK_NAME : name;
}

const capped = (count: number): number => Math.min(count, MAX_DISCOVERED_SECRET_COUNT);

const isTransport = (value: string): value is ToolTransport =>
  (TOOL_TRANSPORTS as readonly string[]).includes(value);

interface Refusal {
  refusal: DiscoveryRefusal;
  kind: "connector" | "plugin";
  name: string;
  transport?: ToolTransport;
  secretCount: number;
  secrets: ToolSecrets;
  plugin?: string;
  pluginVersion?: string;
}

function refused(input: Refusal): ImportCandidate {
  const { plugin, pluginVersion, ...rest } = input;
  return {
    importable: false,
    ...rest,
    key: `refused|${input.kind}|${plugin ?? input.name}|${input.refusal}`,
    ...(plugin === undefined ? {} : { plugin }),
    ...(pluginVersion === undefined ? {} : { pluginVersion }),
  };
}

function importable(
  ref: CandidateRef,
  key: string,
  secretCount: number,
  secrets: ToolSecrets,
): ImportCandidate {
  return { importable: true, ref, key, secretCount: capped(secretCount), secrets };
}

/** Transport lu d'une déclaration : `type`, sinon `stdio` avec une commande, sinon `http` avec une URL. */
function transportOf(declaration: ServerDeclaration): ToolTransport | "unsupported" | undefined {
  switch (declaration.type) {
    case undefined:
      if (declaration.command !== undefined) return "stdio";
      return declaration.url !== undefined ? "http" : undefined;
    case "stdio":
      return "stdio";
    case "http":
    case "streamable-http":
      return "http";
    case "sse":
      return "sse";
    default:
      return "unsupported";
  }
}

function fromStdio(declaration: ServerDeclaration, name: string): ImportCandidate {
  const secrets: ToolSecrets = { env: { ...declaration.env }, headers: {} };
  const secretCount = capped(Object.keys(secrets.env).length);
  const refuse = (refusal: DiscoveryRefusal) =>
    refused({ refusal, kind: "connector", name, transport: "stdio", secretCount, secrets });
  if (declaration.command === undefined) return refuse("invalid_entry");
  const joined = joinCommand(declaration.command, declaration.args ?? []);
  if (!joined.ok) return refuse(joined.refusal);
  return importable(
    { kind: "connector", name, transport: "stdio", command: joined.command },
    `connector|stdio|${joined.command}`,
    secretCount,
    secrets,
  );
}

function fromRemote(
  declaration: ServerDeclaration,
  name: string,
  transport: "http" | "sse",
): ImportCandidate {
  const secrets: ToolSecrets = { env: {}, headers: { ...declaration.headers } };
  const headerCount = Object.keys(secrets.headers).length;
  const refuse = (refusal: DiscoveryRefusal, removed = 0) =>
    refused({
      refusal,
      kind: "connector",
      name,
      transport,
      secretCount: capped(headerCount + removed),
      secrets,
    });
  if (declaration.hasHeadersHelper) return refuse("headers_helper");
  if (declaration.url === undefined) return refuse("invalid_entry");
  const cleaned = cleanDiscoveredUrl(declaration.url);
  if (!cleaned.ok) return refuse(cleaned.refusal);
  return importable(
    { kind: "connector", name, transport, url: cleaned.url },
    `connector|${transport}|${cleaned.url}`,
    headerCount + cleaned.removedSecrets,
    secrets,
  );
}

/**
 * Transforme une déclaration de serveur MCP en candidat à l'import, ou `undefined` pour un serveur
 * à ignorer (`sdk` : interne à une application). `env` et `headers` sont mis à part et comptés ; l'URL
 * est nettoyée ; `command` et `args` sont réunis et validés ; `${VAR}` n'est jamais remplacée ;
 * `headersHelper` et les transports hors `TOOL_TRANSPORTS` (`ws`…) sont refusés.
 */
export function candidateOf(declaration: ServerDeclaration): ImportCandidate | undefined {
  if (declaration.type === "sdk") return undefined;
  const name = displayName(declaration.name);
  const transport = transportOf(declaration);
  const refuse = (refusal: DiscoveryRefusal) =>
    refused({ refusal, kind: "connector", name, secretCount: 0, secrets: NO_SECRETS });
  if (transport === "unsupported") return refuse("unsupported_transport");
  if (transport === undefined || declaration.malformed) return refuse("invalid_entry");
  return transport === "stdio"
    ? fromStdio(declaration, name)
    : fromRemote(declaration, name, transport);
}

/** Où se trouve le plugin installé, d'après son chemin réel et le dossier des plugins du bridge. */
export type PluginLocation = { kind: "inside"; segments: readonly string[] } | { kind: "outside" };

/** Texte de désignation neutralisé et coupé. */
const bounded = (raw: string, max: number): string =>
  neutralizeControlCharacters(raw).slice(0, max);

/**
 * Candidat d'un plugin installé dans Claude Code : désigné par `nom@marketplace` et sa version, jamais
 * par son chemin. Importable seulement dans le dossier des plugins du bridge (la référence de plugin de
 * #117 y est relative) ; sinon `outside_plugins_root`.
 */
export function pluginCandidateOf(
  install: PluginInstall,
  location: PluginLocation,
): ImportCandidate {
  const at = install.plugin.indexOf("@");
  const wellFormed = at > 0 && at < install.plugin.length - 1;
  if (!wellFormed) {
    return refused({
      refusal: "invalid_entry",
      kind: "plugin",
      name: displayName(install.plugin),
      secretCount: 0,
      secrets: NO_SECRETS,
    });
  }
  const plugin = bounded(install.plugin, MAX_TOOL_NAME_LENGTH);
  const name = displayName(install.plugin.slice(0, at));
  const pluginVersion =
    install.version === undefined ? undefined : bounded(install.version, MAX_PLUGIN_VERSION_LENGTH);
  const refuse = (refusal: DiscoveryRefusal) =>
    refused({
      refusal,
      kind: "plugin",
      name,
      secretCount: 0,
      secrets: NO_SECRETS,
      plugin,
      ...(pluginVersion === undefined ? {} : { pluginVersion }),
    });
  if (install.installPath === undefined) return refuse("invalid_entry");
  if (location.kind === "outside") return refuse("outside_plugins_root");
  const path = location.segments.join("/");
  if (
    location.segments.length === 0 ||
    location.segments.some((segment) => segment === "" || segment === PARENT_PATH_SEGMENT) ||
    ABSOLUTE_TOOL_PATH_PATTERN.test(path)
  ) {
    return refuse("invalid_entry");
  }
  if (path.length > MAX_TOOL_PATH_LENGTH) return refuse("too_long");
  return {
    ...importable({ kind: "plugin", name, path }, `plugin|${path}`, 0, NO_SECRETS),
    plugin,
    ...(pluginVersion === undefined ? {} : { pluginVersion }),
  };
}
