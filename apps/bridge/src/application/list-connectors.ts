import type { ClaudeConnector } from "@open-space/shared/domain";
import {
  buildConnectorList,
  connectorOf,
  connectorStatusOf,
  type RawMcpServer,
} from "../domain/connectors/connector-catalog";
import type { ConnectorsListing } from "../domain/connectors/events";
import { connectorScopeOf } from "../domain/connectors/mcp-server-source";
import type { ClaudeConnectorCatalog } from "./ports/claude-connector-catalog";
import type { DomainEventPublisher } from "./ports/domain-event-publisher";
import { isTrustableScope } from "../domain/connectors/connector-trust";
import type { ConnectorTrustRegistry } from "./ports/connector-trust-registry";
import type { Logger } from "./ports/logger";

export interface ListConnectorsDeps {
  catalog: ClaudeConnectorCatalog;
  publisher: DomainEventPublisher;
  logger: Logger;
  /**
   * Autorisations automatiques (#296) : purgées pour un connecteur absent d'une liste complète, et
   * lues pour renseigner `autoAllowed` de chaque connecteur listé (#297).
   */
  trust?: Pick<ConnectorTrustRegistry, "list" | "forget" | "isTrusted">;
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
  /** Empreinte de configuration des connecteurs de la dernière liste (clé : portée + nom), #297. */
  private fingerprints = new Map<string, string>();

  constructor(private readonly deps: ListConnectorsDeps) {}

  execute(options: { refresh?: boolean } = {}): Promise<ConnectorsListing> {
    return this.load(options).then((listing) => this.annotate(listing));
  }

  /**
   * Diffuse la liste à jour, sans relire le catalogue : à appeler après chaque
   * changement du registre d'autorisations automatiques (#297). Sans liste valide : rien.
   */
  announce(): void {
    if (this.current?.state !== "ok") return;
    this.deps.publisher.publish({
      kind: "ConnectorsListed",
      listing: this.annotate(this.current),
    });
  }

  /** Empreinte de la configuration du connecteur de la DERNIÈRE liste, `undefined` si inconnue (#297). */
  fingerprintOf(connector: Pick<ClaudeConnector, "scope" | "name">): string | undefined {
    return this.fingerprints.get(fingerprintKey(connector.scope, connector.name));
  }

  /**
   * `autoAllowed` de chaque connecteur (#297) : vrai si (portée, nom, empreinte) est enregistré.
   * Sans registre, la liste est rendue telle quelle.
   */
  private annotate(listing: ConnectorsListing): ConnectorsListing {
    const { trust } = this.deps;
    if (trust === undefined || listing.state !== "ok") return listing;
    return {
      ...listing,
      connectors: listing.connectors.map((connector) => {
        const fingerprint = this.fingerprintOf(connector);
        const autoAllowed =
          fingerprint !== undefined &&
          isTrustableScope(connector.scope) &&
          trust.isTrusted({ source: connector.scope, name: connector.name, fingerprint });
        return { ...connector, autoAllowed };
      }),
    };
  }

  private load(options: { refresh?: boolean }): Promise<ConnectorsListing> {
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
    this.announce();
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
    let fingerprints = new Map<string, string>();
    try {
      const servers = await this.deps.catalog.read();
      const built = buildConnectorList(servers);
      listing = { state: "ok", ...built };
      fingerprints = fingerprintsOf(servers, built.connectors);
    } catch (error) {
      // Le nom seul : le message d'une erreur du binaire ou du SDK peut contenir un secret.
      this.deps.logger.error(
        `[connecteurs] lecture de la liste impossible (${error instanceof Error ? error.name : "erreur"})`,
      );
      listing = { state: "unavailable" };
    }
    this.purgeTrust(listing);
    const previous = this.current;
    const shown = previous === undefined ? undefined : this.annotate(previous);
    this.current = listing;
    this.fingerprints = fingerprints;
    // Une empreinte modifiée hors d'Open Space retire l'autorisation : la liste est rediffusée.
    if (shown !== undefined && JSON.stringify(shown) !== JSON.stringify(this.annotate(listing))) {
      this.deps.publisher.publish({ kind: "ConnectorsListed", listing: this.annotate(listing) });
    }
    return listing;
  }
}

const fingerprintKey = (scope: string, name: string): string => `${scope} ${name}`;

/** Empreintes (#297) des serveurs retenus dans la liste : le premier serveur de ce nom gagne, comme dans la liste. */
function fingerprintsOf(
  servers: readonly RawMcpServer[],
  connectors: readonly ClaudeConnector[],
): Map<string, string> {
  const result = new Map<string, string>();
  for (const connector of connectors) {
    const raw = servers.find((server) => connectorOf(server)?.name === connector.name);
    if (raw?.fingerprint !== undefined) {
      result.set(fingerprintKey(connector.scope, connector.name), raw.fingerprint);
    }
  }
  return result;
}
