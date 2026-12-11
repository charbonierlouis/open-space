import { runtimeStatusOf, toolLinkReport } from "../domain/tools/link-status";
import { mcpToolName } from "../domain/tools/session-tools";
import type { McpServerState } from "./ports/agent-session-launcher";
import type { CredentialStore } from "./ports/credential-store";
import type { Logger } from "./ports/logger";
import type { DomainEventPublisher } from "./ports/domain-event-publisher";
import { RECONNECT_MESSAGE, type RefreshOAuthCredentials } from "./refresh-oauth-credentials";
import type { LoadedTool } from "./select-session-tools";
import type { ToolHealth } from "./tool-health";

const MESSAGES = {
  unreachable: "le serveur n'a pas répondu ou la commande n'a pas démarré",
  expired: "la clé enregistrée est refusée : reliez l'outil de nouveau",
  unlinked: "le service demande une connexion : reliez l'outil pour la lancer",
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
      /** Renouvellement des jetons OAuth (#191) : tenté quand le service refuse le jeton. */
      renewal: Pick<RefreshOAuthCredentials, "renew">;
      logger: Logger;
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
      const credential = credentials.get(tool.key);
      if (state.status === "needs-auth" && credential?.kind === "oauth") {
        // Jeton refusé : renouvellement d'abord (pour les sessions suivantes), `expired` sinon.
        this.renewAfterRefusal(tool).catch((err: unknown) =>
          this.deps.logger.error("renouvellement OAuth : échec inattendu", err),
        );
        continue;
      }
      const status = runtimeStatusOf(state.status, credential !== undefined);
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

  private async renewAfterRefusal(tool: LoadedTool): Promise<void> {
    const { publisher, health, renewal } = this.deps;
    if ((await renewal.renew(tool.key)).status === "renewed") return;
    health.set(tool.key, "expired");
    publisher.publish({
      kind: "ToolStatusChanged",
      report: toolLinkReport(tool.id, "expired", RECONNECT_MESSAGE),
    });
  }
}
