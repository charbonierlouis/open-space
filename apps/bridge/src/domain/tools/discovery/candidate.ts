import {
  ABSOLUTE_TOOL_PATH_PATTERN,
  MAX_PLUGIN_VERSION_LENGTH,
  MAX_TOOL_NAME_LENGTH,
  MAX_TOOL_PATH_LENGTH,
  PARENT_PATH_SEGMENT,
  type DiscoveryRefusal,
} from "@open-space/shared/domain";
import { neutralizeControlCharacters } from "../../text/neutralize";
import type { PluginInstall } from "./server-declaration";

// Candidat à l'import (#148, réduit aux plugins par #290) : une installation de plugin transformée en
// RÉFÉRENCE (ce que le site peut proposer). Les connecteurs MCP ne s'importent plus : ils viennent de
// Claude Code (`domain/connectors`). Les messages de refus ne reprennent jamais la valeur refusée.

/** Référence proposée, sans identifiant (l'identifiant suggéré est choisi à l'assemblage de la liste). */
export type CandidateRef = { kind: "plugin"; name: string; path: string };

interface CandidateCommon {
  /** Clé de doublon (jamais envoyée) : même chemin de plugin. */
  key: string;
  /** `nom@marketplace` et version. */
  plugin?: string;
  pluginVersion?: string;
}

export type ImportCandidate =
  | (CandidateCommon & { importable: true; ref: CandidateRef })
  | (CandidateCommon & {
      importable: false;
      refusal: DiscoveryRefusal;
      kind: "plugin";
      name: string;
    });

/** Nom affiché quand celui de la déclaration est vide. */
const FALLBACK_NAME = "plugin";

/** Nom affiché : rogné, neutralisé, coupé à `MAX_TOOL_NAME_LENGTH` ; jamais vide. */
function displayName(raw: string): string {
  const name = neutralizeControlCharacters(raw.trim()).slice(0, MAX_TOOL_NAME_LENGTH);
  return name === "" ? FALLBACK_NAME : name;
}

interface Refusal {
  refusal: DiscoveryRefusal;
  name: string;
  plugin?: string;
  pluginVersion?: string;
}

function refused(input: Refusal): ImportCandidate {
  const { plugin, pluginVersion, ...rest } = input;
  return {
    importable: false,
    kind: "plugin",
    ...rest,
    key: `refused|plugin|${plugin ?? input.name}|${input.refusal}`,
    ...(plugin === undefined ? {} : { plugin }),
    ...(pluginVersion === undefined ? {} : { pluginVersion }),
  };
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
    return refused({ refusal: "invalid_entry", name: displayName(install.plugin) });
  }
  const plugin = bounded(install.plugin, MAX_TOOL_NAME_LENGTH);
  const name = displayName(install.plugin.slice(0, at));
  const pluginVersion =
    install.version === undefined ? undefined : bounded(install.version, MAX_PLUGIN_VERSION_LENGTH);
  const refuse = (refusal: DiscoveryRefusal) =>
    refused({
      refusal,
      name,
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
    importable: true,
    ref: { kind: "plugin", name, path },
    key: `plugin|${path}`,
    plugin,
    ...(pluginVersion === undefined ? {} : { pluginVersion }),
  };
}
