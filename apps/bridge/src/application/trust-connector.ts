import type { ClaudeConnectorTrustFailureReason } from "@open-space/shared/domain";
import { describeTrustConnector } from "../domain/connectors/connector-prompts";
import { isTrustableScope } from "../domain/connectors/connector-trust";
import { MAX_PENDING_CONNECTOR_REQUESTS } from "./add-connector";
import type { ListConnectors } from "./list-connectors";
import type { ConnectorTrustRegistry } from "./ports/connector-trust-registry";
import type { LocalConsent } from "./ports/local-consent";
import type { Logger } from "./ports/logger";

export interface TrustConnectorRequest {
  /** Nom (déjà conforme à `isClaudeConnectorName`) du connecteur. */
  name: string;
  trusted: boolean;
  /** Origine (déjà vérifiée) de la page qui demande, affichée dans l'accord local. */
  origin: string;
}

export type ConnectorTrustResult =
  | { type: "connector.trusted"; name: string; trusted: boolean }
  | { type: "connector.trust_failed"; name: string; reason: ClaudeConnectorTrustFailureReason };

type Outcome = { ok: true } | { ok: false; reason: ClaudeConnectorTrustFailureReason };

export interface TrustConnectorDeps {
  list: Pick<ListConnectors, "find" | "fingerprintOf" | "announce">;
  registry: Pick<ConnectorTrustRegistry, "trust" | "forget">;
  /** File des accords locaux (la même que l'ajout et le retrait). */
  consent: LocalConsent;
  logger: Logger;
}

/**
 * Autorisation automatique d'un connecteur (`connector.trust`, #297). L'ACTIVATION exige un accord
 * LOCAL qui cite le nom et la source ; la DÉSACTIVATION n'en demande aucun. Le registre n'est écrit
 * qu'ici, jamais sur le seul ordre du site. Après chaque changement, la liste est rediffusée. Ne
 * rejette jamais : chaque échec est une raison énumérée.
 */
export class TrustConnector {
  private pending = 0;
  private readonly controller = new AbortController();

  constructor(private readonly deps: TrustConnectorDeps) {}

  async execute({ name, trusted, origin }: TrustConnectorRequest): Promise<ConnectorTrustResult> {
    const outcome = trusted ? await this.enable(name, origin) : this.disable(name);
    return outcome.ok
      ? { type: "connector.trusted", name, trusted }
      : { type: "connector.trust_failed", name, reason: outcome.reason };
  }

  /** Arrêt du bridge : l'invite affichée est refusée. */
  abort(): void {
    this.controller.abort();
  }

  private disable(name: string): Outcome {
    const { list, registry, logger } = this.deps;
    const connector = list.find(name);
    if (connector === undefined) return { ok: false, reason: "not_found" };
    if (!isTrustableScope(connector.scope)) return { ok: true }; // jamais autorisé : rien à retirer
    try {
      registry.forget(connector.scope, connector.name);
    } catch (error) {
      logger.error(
        `[connecteurs] autorisation automatique : retrait impossible (${error instanceof Error ? error.name : "erreur"})`,
      );
      return { ok: false, reason: "failed" };
    }
    list.announce();
    return { ok: true };
  }

  private async enable(name: string, origin: string): Promise<Outcome> {
    const { list, registry, consent, logger } = this.deps;
    const connector = list.find(name);
    if (connector === undefined) return { ok: false, reason: "not_found" };
    if (!isTrustableScope(connector.scope)) return { ok: false, reason: "not_allowed" };
    const fingerprint = list.fingerprintOf(connector);
    // Sans empreinte on ne saurait pas reconnaître ce connecteur plus tard : jamais autorisé.
    if (fingerprint === undefined) return { ok: false, reason: "not_allowed" };
    if (!consent.interactive) return { ok: false, reason: "consent_refused" };
    if (this.pending >= MAX_PENDING_CONNECTOR_REQUESTS) return { ok: false, reason: "failed" };
    this.pending += 1;
    try {
      let decision;
      try {
        decision = await consent.ask(
          describeTrustConnector({
            origin,
            name: connector.name,
            source: connector.scope,
            transport: connector.transport,
          }),
          this.controller.signal,
        );
      } catch (error) {
        logger.error(
          `[connecteurs] autorisation automatique : la demande locale a échoué (${error instanceof Error ? error.name : "erreur"})`,
        );
        return { ok: false, reason: "consent_refused" };
      }
      if (!decision.approved) return { ok: false, reason: "consent_refused" };
      // Le connecteur a pu changer (ou disparaître) pendant l'accord : l'accord valait pour CET état.
      const current = list.find(name);
      if (
        current === undefined ||
        current.scope !== connector.scope ||
        list.fingerprintOf(current) !== fingerprint
      ) {
        return { ok: false, reason: "not_found" };
      }
      try {
        registry.trust({ source: connector.scope, name: connector.name, fingerprint });
      } catch (error) {
        logger.error(
          `[connecteurs] autorisation automatique : enregistrement impossible (${error instanceof Error ? error.name : "erreur"})`,
        );
        return { ok: false, reason: "failed" };
      }
    } finally {
      this.pending -= 1;
    }
    list.announce();
    return { ok: true };
  }
}
