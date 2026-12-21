import type { ClaudeConnectorRemoveFailureReason } from "@open-space/shared/domain";
import { describeRemoveConnector } from "../domain/connectors/connector-prompts";
import type { ListConnectors } from "./list-connectors";
import { ClaudeMcpCliError, type ClaudeMcpCli } from "./ports/claude-mcp-cli";
import type { LocalConsent } from "./ports/local-consent";
import type { ConnectorTrustRegistry } from "./ports/connector-trust-registry";
import type { Logger } from "./ports/logger";
import { MAX_PENDING_CONNECTOR_REQUESTS } from "./add-connector";

export interface RemoveConnectorRequest {
  requestId: string;
  /** Nom (déjà conforme à `isClaudeConnectorName`) du connecteur à retirer. */
  name: string;
  /** Origine (déjà vérifiée) de la page qui demande, affichée dans l'accord local. */
  origin: string;
}

export type ConnectorRemoveResult =
  | { type: "connector.removed"; requestId: string; name: string }
  | {
      type: "connector.remove_failed";
      requestId: string;
      reason: ClaudeConnectorRemoveFailureReason;
    };

type Outcome = { ok: true } | { ok: false; reason: ClaudeConnectorRemoveFailureReason };

export interface RemoveConnectorDeps {
  list: Pick<ListConnectors, "execute" | "find">;
  cli: ClaudeMcpCli;
  consent: LocalConsent;
  logger: Logger;
  /** Autorisations automatiques (#296) : l'entrée du connecteur retiré est effacée. */
  trust?: Pick<ConnectorTrustRegistry, "forget">;
}

/**
 * Retrait d'un connecteur de Claude Code (`connector.remove`, D5) : seulement un nom de portée `user`
 * de la DERNIÈRE liste, après accord LOCAL, puis `claude mcp remove <nom> --scope user`. Un
 * connecteur claude.ai ou géré n'est jamais retiré d'ici. Un « not found » de la CLI compte comme
 * retiré. Ne rejette jamais : chaque échec est une raison énumérée.
 */
export class RemoveConnector {
  private pending = 0;
  private readonly controller = new AbortController();

  constructor(private readonly deps: RemoveConnectorDeps) {}

  async execute({
    requestId,
    name,
    origin,
  }: RemoveConnectorRequest): Promise<ConnectorRemoveResult> {
    const outcome = await this.run(name, origin);
    return outcome.ok
      ? { type: "connector.removed", requestId, name }
      : { type: "connector.remove_failed", requestId, reason: outcome.reason };
  }

  /** Arrêt du bridge : l'invite affichée est refusée. */
  abort(): void {
    this.controller.abort();
  }

  private async run(name: string, origin: string): Promise<Outcome> {
    const { list, consent, cli, logger } = this.deps;
    const connector = list.find(name);
    if (connector === undefined) return { ok: false, reason: "unknown_connector" };
    if (connector.scope !== "user") return { ok: false, reason: "not_removable" };
    // Un nom qui ressemble à une option ne doit jamais atteindre la ligne de commande de la CLI.
    if (name.startsWith("-")) return { ok: false, reason: "failed" };
    if (!consent.interactive) return { ok: false, reason: "no_local_approval" };
    if (this.pending >= MAX_PENDING_CONNECTOR_REQUESTS) return { ok: false, reason: "failed" };
    this.pending += 1;
    try {
      let decision;
      try {
        decision = await consent.ask(
          describeRemoveConnector({ origin, name, transport: connector.transport }),
          this.controller.signal,
        );
      } catch (error) {
        logger.error(
          `[connecteurs] retrait : la demande locale a échoué (${error instanceof Error ? error.name : "erreur"})`,
        );
        return { ok: false, reason: "failed" };
      }
      if (!decision.approved) {
        return { ok: false, reason: decision.reason === "timeout" ? "timeout" : "declined" };
      }
      try {
        // « not found » : déjà absent de Claude Code, le but de l'utilisateur est atteint.
        await cli.remove(name, this.controller.signal);
      } catch (error) {
        if (error instanceof ClaudeMcpCliError && error.reason !== "already_exists") {
          return { ok: false, reason: error.reason };
        }
        logger.info(
          `[connecteurs] retrait : échec inattendu (${error instanceof Error ? error.name : "erreur"})`,
        );
        return { ok: false, reason: "failed" };
      }
      // Retiré de Claude Code : plus d'autorisation automatique pour ce nom (#296).
      try {
        this.deps.trust?.forget("user", name);
      } catch (error) {
        logger.error(
          `[connecteurs] retrait : autorisation automatique non effacée (${error instanceof Error ? error.name : "erreur"})`,
        );
      }
    } finally {
      this.pending -= 1;
    }
    await list.execute({ refresh: true });
    return { ok: true };
  }
}
