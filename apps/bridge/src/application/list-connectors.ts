import type { ClaudeConnector } from "@open-space/shared/domain";
import {
  buildConnectorList,
  connectorStatusOf,
  type RawMcpServer,
} from "../domain/connectors/connector-catalog";
import type { ConnectorsListing } from "../domain/connectors/events";
import { connectorScopeOf } from "../domain/connectors/mcp-server-source";
import type { ClaudeConnectorCatalog } from "./ports/claude-connector-catalog";
import type { DomainEventPublisher } from "./ports/domain-event-publisher";
import type { ConnectorTrustRegistry } from "./ports/connector-trust-registry";
import type { Logger } from "./ports/logger";

export interface ListConnectorsDeps {
  catalog: ClaudeConnectorCatalog;
  publisher: DomainEventPublisher;
  logger: Logger;
  /** Autorisations automatiques (#296) : purgées pour un connecteur absent d'une liste complète. */
  trust?: Pick<ConnectorTrustRegistry, "list" | "forget">;
}

/** État d'un serveur vu pendant une session : de quoi mettre à jour la liste, rien de plus. */
export type ObservedMcpServer = Pick<RawMcpServer, "name" | "status" | "source">;

/**
 * Liste des connecteurs Claude Code (`connectors.list`, D1) : lue auprès du binaire Claude, gardée en
 * mémoire (aucune lecture sans `refresh` tant qu'une liste valide existe), partagée entre les
 * demandes simultanées. C'est aussi la mémoire des cas d'usage d'ajout, de connexion et de retrait :
 * un nom absent de la DERNIÈRE liste n'est jamais touché. Une liste qui change après une première
 * lecture est diffusée à toutes les connexions (`ConnectorsListed`). Ne rejette jamais : une lecture
 * impossible donne `unavailable`, la cause va au journal.
 */
export class ListConnectors {
  private current: ConnectorsListing | undefined;
  private inFlight: Promise<ConnectorsListing> | undefined;
  /** Relecture demandée pendant une lecture en cours : lancée dès que celle-ci se termine. */
  private queued: Promise<ConnectorsListing> | undefined;

  constructor(private readonly deps: ListConnectorsDeps) {}

  execute(options: { refresh?: boolean } = {}): Promise<ConnectorsListing> {
    const refresh = options.refresh === true;
    const running = this.inFlight;
    if (running !== undefined) {
      if (!refresh) return running;
      // Le catalogue a pu changer après le début de la lecture en cours (ajout, retrait) : une
      // nouvelle lecture suit, partagée entre tous les rafraîchissements demandés entre-temps.
      this.queued ??= running.then(() => {
        this.queued = undefined;
        return this.startRead();
      });
      return this.queued;
    }
    if (!refresh && this.current?.state === "ok") return Promise.resolve(this.current);
    return this.startRead();
  }

  private startRead(): Promise<ConnectorsListing> {
    const started = this.read().finally(() => {
      if (this.inFlight === started) this.inFlight = undefined;
    });
    this.inFlight = started;
    return started;
  }

  /** Connecteur de la DERNIÈRE liste valide ; `undefined` sans liste, après un échec ou si absent. */
  find(name: string): ClaudeConnector | undefined {
    return this.current?.state === "ok"
      ? this.current.connectors.find((connector) => connector.name === name)
      : undefined;
  }

  /**
   * État d'un connecteur vu par une session (un serveur de la liste dont la source et le nom
   * correspondent) : la liste est mise à jour et diffusée si l'état a changé. Un serveur inconnu de la
   * liste ou d'une autre portée est ignoré.
   */
  observe(servers: readonly ObservedMcpServer[]): void {
    const current = this.current;
    if (current?.state !== "ok") return;
    let changed = false;
    const connectors = current.connectors.map((connector) => {
      const seen = servers.find(
        (server) =>
          server.name === connector.name && connectorScopeOf(server.source) === connector.scope,
      );
      if (seen === undefined) return connector;
      const status = connectorStatusOf(seen.status);
      if (status === connector.status) return connector;
      changed = true;
      return { ...connector, status };
    });
    if (!changed) return;
    this.current = { ...current, connectors };
    this.deps.publisher.publish({ kind: "ConnectorsListed", listing: this.current });
  }

  /**
   * Un connecteur absent d'une liste `ok`, complète (ni `truncated` ni `unavailable`) et stable (la
   * lecture du catalogue attend la stabilité), perd son autorisation automatique (#296). Un échec du
   * disque n'empêche pas la liste : le nom de l'erreur seul va au journal.
   */
  private purgeTrust(listing: ConnectorsListing): void {
    const { trust, logger } = this.deps;
    if (trust === undefined || listing.state !== "ok" || listing.truncated) return;
    for (const entry of trust.list()) {
      const present = listing.connectors.some(
        (connector) => connector.scope === entry.source && connector.name === entry.name,
      );
      if (present) continue;
      try {
        trust.forget(entry.source, entry.name);
      } catch (error) {
        logger.error(
          `[connecteurs] autorisation automatique : purge impossible (${error instanceof Error ? error.name : "erreur"})`,
        );
      }
    }
  }

  private async read(): Promise<ConnectorsListing> {
    let listing: ConnectorsListing;
    try {
      const servers = await this.deps.catalog.read();
      listing = { state: "ok", ...buildConnectorList(servers) };
    } catch (error) {
      // Le nom seul : le message d'une erreur du binaire ou du SDK peut contenir un secret.
      this.deps.logger.error(
        `[connecteurs] lecture de la liste impossible (${error instanceof Error ? error.name : "erreur"})`,
      );
      listing = { state: "unavailable" };
    }
    this.purgeTrust(listing);
    const previous = this.current;
    this.current = listing;
    if (previous !== undefined && JSON.stringify(previous) !== JSON.stringify(listing)) {
      this.deps.publisher.publish({ kind: "ConnectorsListed", listing });
    }
    return listing;
  }
}
