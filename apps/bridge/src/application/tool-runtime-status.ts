import { runtimeStatusOf, toolLinkReport } from "../domain/tools/link-status";
import { mcpToolName } from "../domain/tools/session-tools";
import type { McpServerState } from "./ports/agent-session-launcher";
import type { CredentialStore } from "./ports/credential-store";
import type { DomainEventPublisher } from "./ports/domain-event-publisher";
import type { LoadedTool } from "./select-session-tools";
import type { ToolHealth } from "./tool-health";

const MESSAGES = {
  unreachable: "le serveur n'a pas répondu ou la commande n'a pas démarré",
  expired: "la clé enregistrée est refusée : reliez l'outil de nouveau",
  unlinked: "le service demande une connexion (OAuth) que ce bridge ne gère pas encore",
} as const;

/**
 * Statuts des outils chargés, rapportés par le moteur après le démarrage de la session : une panne
 * (`unreachable`, `expired`) est diffusée par `tool.status` et mémorisée pour `tools.check`. Ne
 * tient compte que des serveurs reliés de CETTE session (jamais du serveur de verdict ni d'un
 * serveur inconnu). Les messages sont ceux du bridge, jamais le texte brut du serveur.
 */
export class ToolRuntimeStatus {
  constructor(
    private readonly deps: {
      credentials: CredentialStore;
      publisher: DomainEventPublisher;
      health: ToolHealth;
    },
  ) {}

  /** Retourne les noms complets des outils annotés lecture seule par les serveurs reliés. */
  apply(loaded: readonly LoadedTool[], states: readonly McpServerState[]): string[] {
    const { credentials, publisher, health } = this.deps;
    const readOnly: string[] = [];
    for (const state of states) {
      const tool = loaded.find((candidate) => candidate.id === state.name);
      if (!tool) continue;
      readOnly.push(...state.readOnlyTools.map((name) => mcpToolName(tool.id, name)));
      const status = runtimeStatusOf(state.status, credentials.get(tool.key) !== undefined);
      if (status === undefined) continue;
      if (status === "linked") {
        // Retour à la normale : annoncé seulement s'il y avait une panne connue.
        if (health.get(tool.key) === undefined) continue;
        health.clear(tool.key);
        publisher.publish({ kind: "ToolStatusChanged", report: toolLinkReport(tool.id, "linked") });
        continue;
      }
      health.set(tool.key, status);
      publisher.publish({
        kind: "ToolStatusChanged",
        report: toolLinkReport(tool.id, status, MESSAGES[status as keyof typeof MESSAGES]),
      });
    }
    return readOnly;
  }
}
