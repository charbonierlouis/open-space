import {
  MAX_TOOL_ID_LENGTH,
  TOOL_ID_PATTERN,
  BROWSER_TOOL_ID,
  type ToolSecretsOutcome,
} from "@open-space/shared/domain";
import { candidateOf } from "../domain/tools/discovery/candidate";
import type { CandidateRef } from "../domain/tools/discovery/candidate";
import { storableCredential } from "../domain/tools/discovery/storable-credential";
import type { ServerDeclaration } from "../domain/tools/discovery/server-declaration";
import type { ToolRef } from "../domain/tools/tool-ref";
import { MAX_CONFIG_FILE_BYTES } from "./discover-installed-tools";
import type {
  DiscoveredEntryRegistry,
  RememberedEntry,
  SourceLocator,
} from "./discovered-entry-registry";
import type { ClaudeConfigReader, ConfigReading } from "./ports/claude-config-reader";
import type { CredentialStore } from "./ports/credential-store";
import type { Logger } from "./ports/logger";
import type { ToolApprovalRegistry } from "./ports/tool-approval-registry";
import type { ToolInspector } from "./tool-inspector";

export interface StoreDiscoveredSecretsDeps {
  reader: ClaudeConfigReader;
  registry: DiscoveredEntryRegistry;
  inspector: ToolInspector;
  credentials: CredentialStore;
  approvals: ToolApprovalRegistry;
  logger: Logger;
}

/** Couple de `tools.store_secrets` et son issue. */
export interface SecretsRequest {
  entryId: string;
  toolId: string;
}
export interface SecretsResult extends SecretsRequest {
  outcome: ToolSecretsOutcome;
}

/**
 * Range dans le coffre local (#117), À LA DEMANDE de l'utilisateur, les secrets d'entrées découvertes.
 * Le bridge RELIT la source (aucun secret ne transite par le protocole) et range sous l'identifiant de
 * l'outil ET l'empreinte de la référence découverte : un `toolId` qui désigne une autre référence n'en
 * hérite jamais. Ranger n'est PAS relier : aucune autorisation n'est écrite, la confirmation locale de
 * `tool.link` reste obligatoire. N'écrit jamais dans les fichiers de configuration de Claude.
 */
export class StoreDiscoveredSecrets {
  constructor(private readonly deps: StoreDiscoveredSecretsDeps) {}

  async execute(
    connectionId: string,
    requests: readonly SecretsRequest[],
  ): Promise<SecretsResult[]> {
    // Une source n'est relue qu'une fois par commande.
    const readings = new Map<string, Promise<ConfigReading<ServerDeclaration[]>>>();
    const results: SecretsResult[] = [];
    for (const { entryId, toolId } of requests) {
      const outcome = await this.store(connectionId, entryId, toolId, readings);
      results.push({ entryId, toolId, outcome });
    }
    return results;
  }

  private async store(
    connectionId: string,
    entryId: string,
    toolId: string,
    readings: Map<string, Promise<ConfigReading<ServerDeclaration[]>>>,
  ): Promise<ToolSecretsOutcome> {
    if (
      !TOOL_ID_PATTERN.test(toolId) ||
      toolId.length > MAX_TOOL_ID_LENGTH ||
      toolId === BROWSER_TOOL_ID
    ) {
      return "invalid_tool_id";
    }
    const lookup = this.deps.registry.lookup(connectionId, entryId);
    if (lookup.state !== "found") return lookup.state === "expired" ? "expired" : "unknown_entry";
    const { entry } = lookup;
    if (!entry.importable) return "not_importable";

    const current = await this.relocate(entry, readings);
    if (current === undefined) return "source_changed";
    const credential = storableCredential(current);
    if (!credential.ok) return "failed";
    if (credential.credential === undefined) return "no_secrets";

    const key = this.keyOf(toolId, current.ref);
    if (key === undefined) return "failed";
    // Ranger n'écrase jamais : ni une clé déjà rangée pour cet outil et cette empreinte, ni celle d'un
    // outil déjà relié (un client hostile remplacerait la clé de l'utilisateur par celle de Claude).
    const fingerprint = key.slice(toolId.length + 1);
    if (
      this.deps.credentials.get(key) !== undefined ||
      this.deps.approvals.approvedFingerprint(toolId) === fingerprint
    ) {
      return "failed";
    }
    try {
      this.deps.credentials.set(key, credential.credential);
    } catch (err) {
      // Le message d'une erreur d'écriture ne doit jamais contenir de secret : seul son type est noté.
      this.deps.logger.error(
        `rangement des secrets importés : écriture impossible (${err instanceof Error ? err.name : "erreur"})`,
      );
      return "failed";
    }
    return "stored";
  }

  /** Relit les sources de l'entrée : la première qui retrouve la MÊME référence fournit les secrets. */
  private async relocate(
    entry: RememberedEntry,
    readings: Map<string, Promise<ConfigReading<ServerDeclaration[]>>>,
  ) {
    for (const locator of entry.locators) {
      const declaration = await this.declarationAt(locator, readings);
      const candidate = declaration === undefined ? undefined : candidateOf(declaration);
      if (
        candidate?.importable &&
        candidate.key === entry.key &&
        // La clé de doublon ignore le transport : la source relue doit proposer la MÊME référence.
        (candidate.ref.kind !== "connector" || candidate.ref.transport === entry.transport)
      ) {
        return candidate;
      }
    }
    return undefined;
  }

  private async declarationAt(
    locator: SourceLocator,
    readings: Map<string, Promise<ConfigReading<ServerDeclaration[]>>>,
  ): Promise<ServerDeclaration | undefined> {
    const { reader } = this.deps;
    const limits = { maxBytes: MAX_CONFIG_FILE_BYTES };
    const read = (label: string, load: () => Promise<ConfigReading<ServerDeclaration[]>>) => {
      let pending = readings.get(label);
      if (pending === undefined) {
        pending = load().catch((): ConfigReading<ServerDeclaration[]> => ({ state: "unreadable" }));
        readings.set(label, pending);
      }
      return pending;
    };
    let reading: ConfigReading<ServerDeclaration[]>;
    switch (locator.kind) {
      case "plugin":
        return undefined;
      case "desktop":
        reading = await read("desktop", () => reader.readDesktopConfig(limits));
        break;
      case "project_mcp":
        reading = await read(`mcp:${locator.directory}`, () =>
          reader.readProjectMcp(locator.directory, limits),
        );
        break;
      case "claude_json_user":
      case "claude_json_project": {
        const projectPath =
          locator.kind === "claude_json_project" ? locator.projectPath : undefined;
        reading = await read(`claude.json:${projectPath ?? ""}`, async () => {
          const json = await reader.readClaudeJson(limits);
          if (json.state !== "ok") return json;
          const servers =
            projectPath === undefined
              ? json.value.user
              : (json.value.projects.find((project) => project.path === projectPath)?.servers ??
                []);
          return { state: "ok", value: servers };
        });
        break;
      }
    }
    return reading.state === "ok"
      ? reading.value.find((declaration) => declaration.name === locator.serverName)
      : undefined;
  }

  /** Clé du coffre : l'outil ET l'empreinte de la référence découverte (calculée comme pour `tool.link`). */
  private keyOf(toolId: string, ref: CandidateRef): string | undefined {
    const toolRef: ToolRef =
      ref.kind === "plugin"
        ? { kind: "plugin", id: toolId, name: ref.name, path: ref.path }
        : ref.transport === "stdio"
          ? {
              kind: "connector",
              id: toolId,
              name: ref.name,
              transport: "stdio",
              command: ref.command,
            }
          : {
              kind: "connector",
              id: toolId,
              name: ref.name,
              transport: ref.transport,
              url: ref.url,
            };
    const inspection = this.deps.inspector.inspect(toolRef);
    return inspection.outcome === "ready" ? inspection.key : undefined;
  }
}
