import path from "node:path";
import { MAX_DISCOVERED_TOOLS, type DiscoverySourceState } from "@open-space/shared/domain";
import { pluginCandidateOf } from "../domain/tools/discovery/candidate";
import type { PluginLocation } from "../domain/tools/discovery/candidate";
import type {
  DiscoveredEntry,
  DiscoveryOutcome,
} from "../domain/tools/discovery/discovery-outcome";
import {
  mergeCandidates,
  type CandidateOccurrence,
  type MergedCandidate,
} from "../domain/tools/discovery/merge";
import type { PluginInstall } from "../domain/tools/discovery/server-declaration";
import { suggestToolId } from "../domain/tools/discovery/tool-id-suggestion";
import type { ClaudeConfigReader } from "./ports/claude-config-reader";
import type { DiscoveryEntryIds } from "./ports/discovery-entry-ids";
import type { Logger } from "./ports/logger";
import type { WorkspaceFileSystem } from "./ports/workspace-file-system";

/**
 * Taille maximale lue pour le registre des plugins : au-delà, `too_large`, rien n'en est lu.
 */
export const MAX_CONFIG_FILE_BYTES = 8 * 1024 * 1024;

export interface DiscoverInstalledToolsDeps {
  reader: ClaudeConfigReader;
  /** Chemin réel des plugins (liens suivis) : seul le chemin réel décide s'ils sont dans le dossier. */
  fs: Pick<WorkspaceFileSystem, "realPath" | "isDirectory">;
  ids: DiscoveryEntryIds;
  logger: Logger;
  /** Dossier des plugins du bridge (`OPEN_SPACE_PLUGINS_ROOT`), chemin absolu. */
  pluginsRoot: string;
}

/**
 * Découverte des plugins déjà installés dans Claude Code (`tools.discover`, #148, réduite aux plugins
 * par #290 : les connecteurs viennent de Claude Code, `connectors.list`). Lecture SEULE et bornée ;
 * une seule découverte à la fois par connexion (une demande reçue pendant la lecture reçoit la même
 * réponse). La réponse ne contient aucun chemin de l'ordinateur.
 */
export class DiscoverInstalledTools {
  private readonly running = new Map<string, Promise<DiscoveryOutcome>>();

  constructor(private readonly deps: DiscoverInstalledToolsDeps) {}

  execute(connectionId: string): Promise<DiscoveryOutcome> {
    const running = this.running.get(connectionId);
    if (running) return running;
    const started = this.discover().finally(() => {
      this.running.delete(connectionId);
    });
    this.running.set(connectionId, started);
    return started;
  }

  private async discover(): Promise<DiscoveryOutcome> {
    const { reader, ids } = this.deps;
    const plugins = await this.load(() =>
      reader.readInstalledPlugins({ maxBytes: MAX_CONFIG_FILE_BYTES }),
    );
    const occurrences: CandidateOccurrence[] = (plugins.value ?? []).map((install) => ({
      candidate: pluginCandidateOf(install, this.locatePlugin(install)),
      origin: { source: "claude_code_plugins" },
    }));
    const merged = mergeCandidates(occurrences);
    const kept = merged.slice(0, MAX_DISCOVERED_TOOLS);
    return {
      sources: [{ source: "claude_code_plugins", state: plugins.state }],
      entries: this.toEntries(kept, ids),
      truncated: merged.length > kept.length || kept.some((item) => item.originsTruncated),
    };
  }

  /**
   * Lit le registre sans jamais laisser passer d'erreur : le moindre échec devient `unreadable`. Seul
   * l'état est journalisé : jamais le message d'une erreur (il peut citer un extrait du fichier).
   */
  private async load(
    read: () => ReturnType<ClaudeConfigReader["readInstalledPlugins"]>,
  ): Promise<{ state: DiscoverySourceState; value: PluginInstall[] | undefined }> {
    try {
      const reading = await read();
      return reading.state === "ok"
        ? { state: "ok", value: reading.value }
        : { state: reading.state, value: undefined };
    } catch {
      this.deps.logger.info("Découverte d'outils : registre des plugins illisible.");
      return { state: "unreadable", value: undefined };
    }
  }

  /** Plugin dans le dossier des plugins du bridge ? Le chemin RÉEL (liens suivis) décide. */
  private locatePlugin(install: PluginInstall): PluginLocation {
    const { fs, pluginsRoot } = this.deps;
    const outside: PluginLocation = { kind: "outside" };
    if (install.installPath === undefined) return outside;
    const root = fs.realPath(pluginsRoot);
    const real = fs.realPath(install.installPath);
    if (root === null || real === null || !fs.isDirectory(real)) return outside;
    const relative = path.relative(root, real);
    const segments = relative.split(path.sep);
    if (relative === "" || segments[0] === ".." || path.isAbsolute(relative)) return outside;
    return { kind: "inside", segments };
  }

  /** Entrées de la réponse, avec des identifiants aléatoires et des identifiants d'outil suggérés uniques. */
  private toEntries(merged: readonly MergedCandidate[], ids: DiscoveryEntryIds): DiscoveredEntry[] {
    const taken = new Set<string>();
    return merged.map(({ candidate, origins }): DiscoveredEntry => {
      const common = {
        entryId: ids.newEntryId(),
        origins,
        ...(candidate.plugin === undefined ? {} : { plugin: candidate.plugin }),
        ...(candidate.pluginVersion === undefined
          ? {}
          : { pluginVersion: candidate.pluginVersion }),
      };
      if (!candidate.importable) {
        return {
          ...common,
          importable: false,
          refusal: candidate.refusal,
          kind: candidate.kind,
          name: candidate.name,
        };
      }
      const id = suggestToolId(candidate.ref.name, taken);
      taken.add(id);
      return { ...common, importable: true, tool: { ...candidate.ref, id } };
    });
  }
}
