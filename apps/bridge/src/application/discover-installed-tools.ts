import path from "node:path";
import {
  MAX_DISCOVERED_TOOLS,
  MAX_DISCOVERY_SOURCE_REPORTS,
  TOOL_DISCOVERY_SOURCES,
  type DiscoverySourceState,
  type ToolDiscoverySource,
} from "@open-space/shared/domain";
import { candidateOf, pluginCandidateOf } from "../domain/tools/discovery/candidate";
import type { PluginLocation } from "../domain/tools/discovery/candidate";
import type {
  DiscoveredEntry,
  DiscoveryOutcome,
  DiscoverySourceStatus,
} from "../domain/tools/discovery/discovery-outcome";
import {
  mergeCandidates,
  type CandidateOccurrence,
  type DiscoveryOrigin,
  type MergedCandidate,
} from "../domain/tools/discovery/merge";
import { projectNameOf } from "../domain/tools/discovery/project-name";
import type {
  PluginInstall,
  ServerDeclaration,
} from "../domain/tools/discovery/server-declaration";
import { storableSecretCount } from "../domain/tools/discovery/storable-credential";
import { suggestToolId } from "../domain/tools/discovery/tool-id-suggestion";
import type { DiscoveredEntryRegistry, SourceLocator } from "./discovered-entry-registry";
import type { ClaudeConfigReader, ConfigReading } from "./ports/claude-config-reader";
import type { DiscoveryEntryIds } from "./ports/discovery-entry-ids";
import type { Logger } from "./ports/logger";
import type { WorkspaceFileSystem } from "./ports/workspace-file-system";

/**
 * Taille maximale lue pour chaque fichier de configuration : `~/.claude.json` contient aussi
 * l'historique et les caches de Claude Code et peut être volumineux ; au-delà, `too_large`.
 */
export const MAX_CONFIG_FILE_BYTES = 8 * 1024 * 1024;

/** Projets connus du bridge : ceux que liste `ListProjects`, avec leur dossier. */
export interface KnownProjects {
  listDirectories(): {
    projects: Array<{ name: string; directory: string }>;
    truncated: boolean;
  };
}

export interface DiscoverInstalledToolsDeps {
  reader: ClaudeConfigReader;
  projects: KnownProjects;
  /** Chemin réel des plugins (liens suivis) : seul le chemin réel décide s'ils sont dans le dossier. */
  fs: Pick<WorkspaceFileSystem, "realPath" | "isDirectory">;
  ids: DiscoveryEntryIds;
  registry: DiscoveredEntryRegistry;
  logger: Logger;
  /** Dossier des plugins du bridge (`OPEN_SPACE_PLUGINS_ROOT`), chemin absolu. */
  pluginsRoot: string;
}

/** Lecture d'une source : l'état, et le contenu s'il est lisible. */
interface Loaded<T> {
  state: DiscoverySourceState;
  value: T | undefined;
}

/**
 * Découverte des connecteurs et plugins déjà installés dans Claude Code et Claude Desktop (`tools.discover`).
 * Lecture SEULE et bornée ; une source en échec n'empêche pas les autres ; une seule découverte à la fois
 * par connexion (une demande reçue pendant la lecture reçoit la même réponse). La réponse ne contient
 * aucun secret ni chemin de l'ordinateur ; les correspondances `entryId` → source restent en mémoire.
 */
export class DiscoverInstalledTools {
  private readonly running = new Map<string, Promise<DiscoveryOutcome>>();
  /** Connexions fermées pendant une découverte en cours (oubliées dès qu'elle se termine). */
  private readonly released = new Set<string>();

  constructor(private readonly deps: DiscoverInstalledToolsDeps) {}

  execute(connectionId: string): Promise<DiscoveryOutcome> {
    const running = this.running.get(connectionId);
    if (running) return running;
    const started = this.discover(connectionId).finally(() => {
      this.running.delete(connectionId);
      this.released.delete(connectionId);
    });
    this.running.set(connectionId, started);
    return started;
  }

  /** La connexion est fermée : une découverte en cours ne laissera aucune correspondance en mémoire. */
  release(connectionId: string): void {
    if (this.running.has(connectionId)) this.released.add(connectionId);
  }

  private async discover(connectionId: string): Promise<DiscoveryOutcome> {
    const { reader, projects, registry, ids } = this.deps;
    const limits = { maxBytes: MAX_CONFIG_FILE_BYTES };
    const known = projects.listDirectories();
    const reports = new Map<ToolDiscoverySource, DiscoverySourceStatus>();
    const projectReports: DiscoverySourceStatus[] = [];
    const occurrences: Array<CandidateOccurrence<SourceLocator>> = [];

    const claudeJson = await this.load("~/.claude.json", () => reader.readClaudeJson(limits));
    reports.set("claude_code_user", { source: "claude_code_user", state: claudeJson.state });
    reports.set("claude_code_project", { source: "claude_code_project", state: claudeJson.state });
    for (const declaration of claudeJson.value?.user ?? []) {
      this.collect(
        occurrences,
        declaration,
        { source: "claude_code_user" },
        {
          kind: "claude_json_user",
          serverName: declaration.name,
        },
      );
    }
    for (const project of claudeJson.value?.projects ?? []) {
      const origin = {
        source: "claude_code_project",
        project: projectNameOf(project.path),
      } as const;
      for (const declaration of project.servers) {
        this.collect(occurrences, declaration, origin, {
          kind: "claude_json_project",
          projectPath: project.path,
          serverName: declaration.name,
        });
      }
    }

    for (const project of known.projects) {
      const mcp = await this.load(".mcp.json", () =>
        reader.readProjectMcp(project.directory, limits),
      );
      // Un `.mcp.json` absent est la norme : seul un échec est signalé.
      if (mcp.state !== "ok" && mcp.state !== "absent") {
        projectReports.push({
          source: "claude_code_project",
          state: mcp.state,
          project: project.name,
        });
      }
      for (const declaration of mcp.value ?? []) {
        this.collect(
          occurrences,
          declaration,
          { source: "claude_code_project", project: project.name },
          { kind: "project_mcp", directory: project.directory, serverName: declaration.name },
        );
      }
    }

    const plugins = await this.load("plugins", () => reader.readInstalledPlugins(limits));
    reports.set("claude_code_plugins", { source: "claude_code_plugins", state: plugins.state });
    for (const install of plugins.value ?? []) {
      occurrences.push({
        candidate: pluginCandidateOf(install, this.locatePlugin(install)),
        origin: { source: "claude_code_plugins" },
        locator: { kind: "plugin" },
      });
    }

    const desktop = await this.load("claude_desktop_config.json", () =>
      reader.readDesktopConfig(limits),
    );
    reports.set("claude_desktop", { source: "claude_desktop", state: desktop.state });
    for (const declaration of desktop.value ?? []) {
      this.collect(
        occurrences,
        declaration,
        { source: "claude_desktop" },
        {
          kind: "desktop",
          serverName: declaration.name,
        },
      );
    }

    const merged = mergeCandidates(occurrences);
    const kept = merged.slice(0, MAX_DISCOVERED_TOOLS);
    const entries = this.toEntries(kept, ids);
    // La connexion s'est fermée pendant la lecture : plus personne ne recevra la réponse, rien n'est gardé.
    if (!this.released.has(connectionId)) {
      registry.replace(
        connectionId,
        kept.map((item, index) => ({
          entryId: entries[index]!.entryId,
          importable: item.candidate.importable,
          key: item.candidate.key,
          ...(item.candidate.importable && item.candidate.ref.kind === "connector"
            ? { transport: item.candidate.ref.transport }
            : {}),
          locators: item.locators,
        })),
      );
    }

    const orderedReports = [
      ...TOOL_DISCOVERY_SOURCES.map((source) => reports.get(source)!),
      ...projectReports,
    ];
    return {
      sources: orderedReports.slice(0, MAX_DISCOVERY_SOURCE_REPORTS),
      entries,
      truncated:
        known.truncated ||
        merged.length > kept.length ||
        kept.some((item) => item.originsTruncated) ||
        orderedReports.length > MAX_DISCOVERY_SOURCE_REPORTS,
    };
  }

  /**
   * Lit une source sans jamais laisser passer d'erreur : le moindre échec devient `unreadable`. Seul
   * l'état et le nom de la source sont journalisés : jamais le message d'une erreur (il peut citer un
   * extrait du fichier).
   */
  private async load<T>(label: string, read: () => Promise<ConfigReading<T>>): Promise<Loaded<T>> {
    let reading: ConfigReading<T>;
    try {
      reading = await read();
    } catch {
      this.deps.logger.info(`Découverte d'outils : source ${label} illisible.`);
      return { state: "unreadable", value: undefined };
    }
    return reading.state === "ok"
      ? { state: "ok", value: reading.value }
      : { state: reading.state, value: undefined };
  }

  private collect(
    occurrences: Array<CandidateOccurrence<SourceLocator>>,
    declaration: ServerDeclaration,
    origin: DiscoveryOrigin,
    locator: SourceLocator,
  ): void {
    const candidate = candidateOf(declaration);
    if (candidate !== undefined) occurrences.push({ candidate, origin, locator });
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
  private toEntries(
    merged: ReadonlyArray<MergedCandidate<SourceLocator>>,
    ids: DiscoveryEntryIds,
  ): DiscoveredEntry[] {
    const taken = new Set<string>();
    return merged.map(({ candidate, origins }) => {
      const common = {
        entryId: ids.newEntryId(),
        origins,
        secretCount: candidate.secretCount,
        storableSecretCount: candidate.importable ? storableSecretCount(candidate) : 0,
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
          ...(candidate.transport === undefined ? {} : { transport: candidate.transport }),
        };
      }
      const id = suggestToolId(candidate.ref.name, taken);
      taken.add(id);
      return { ...common, importable: true, tool: { ...candidate.ref, id } };
    });
  }
}
