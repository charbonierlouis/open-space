import {
  bearerHeadersOf,
  renewedOAuthCredential,
  type OAuthCredential,
} from "../domain/tools/credential";
import { toolLinkReport, type ToolLinkReport } from "../domain/tools/link-status";
import { hasExpired, needsRefresh } from "../domain/tools/oauth/token-expiry";
import type { Clock } from "./ports/clock";
import type { CredentialStore } from "./ports/credential-store";
import type { DomainEventPublisher } from "./ports/domain-event-publisher";
import type { Logger } from "./ports/logger";
import type { TokenExchanger } from "./ports/token-exchanger";
import type { LoadedTool } from "./select-session-tools";
import type { ToolHealth } from "./tool-health";

export const RECONNECT_MESSAGE = "reconnectez ce connecteur";

export type RenewalResult =
  | { status: "renewed"; credential: OAuthCredential }
  | { status: "failed"; reason: "none" | "no_refresh_token" | "rejected" | "unavailable" };

export interface PreparedTools {
  loaded: LoadedTool[];
  /** Outils dont le jeton a échu et n'a pas pu être renouvelé : retirés de la session. */
  expired: ToolLinkReport[];
}

export interface RefreshOAuthCredentialsDeps {
  credentials: CredentialStore;
  tokens: TokenExchanger;
  clock: Clock;
  publisher: DomainEventPublisher;
  health: ToolHealth;
  logger: Logger;
}

/**
 * Renouvellement des jetons OAuth (#191) : avant chaque session, un jeton proche de l'échéance est
 * renouvelé ; si c'est impossible et qu'il a échu, l'outil devient `expired` (« reconnectez ce
 * connecteur ») et n'est pas chargé. Un renouvellement à la fois par outil (les jetons de
 * renouvellement peuvent tourner). Ni jeton ni réponse du service dans un message ou un journal.
 */
export class RefreshOAuthCredentials {
  private readonly inFlight = new Map<string, Promise<RenewalResult>>();
  private readonly controller = new AbortController();

  constructor(private readonly deps: RefreshOAuthCredentialsDeps) {}

  /** Une session aurait-elle à attendre un renouvellement ? (Sinon, le lancement reste immédiat.) */
  hasWork(loaded: readonly LoadedTool[]): boolean {
    return loaded.some((tool) => {
      const credential = this.deps.credentials.get(tool.key);
      return (
        credential?.kind === "oauth" && needsRefresh(this.deps.clock.now(), credential.expiresAt)
      );
    });
  }

  async prepare(loaded: readonly LoadedTool[]): Promise<PreparedTools> {
    const { credentials, clock, health, publisher } = this.deps;
    const ready: LoadedTool[] = [];
    const expired: ToolLinkReport[] = [];
    for (const tool of loaded) {
      const credential = credentials.get(tool.key);
      if (credential?.kind !== "oauth" || !needsRefresh(clock.now(), credential.expiresAt)) {
        ready.push(tool);
        continue;
      }
      const result = await this.renew(tool.key);
      if (result.status === "renewed") {
        ready.push(withBearer(tool, result.credential));
      } else if (!hasExpired(clock.now(), credential.expiresAt)) {
        // Le service ne répond pas, mais le jeton vaut encore : la session l'essaie.
        ready.push(tool);
      } else {
        const report = toolLinkReport(tool.id, "expired", RECONNECT_MESSAGE);
        health.set(tool.key, "expired");
        publisher.publish({ kind: "ToolStatusChanged", report });
        expired.push(report);
      }
    }
    return { loaded: ready, expired };
  }

  /** Renouvelle l'identifiant `oauth` rangé sous `key` (appels simultanés fusionnés). */
  renew(key: string): Promise<RenewalResult> {
    const running = this.inFlight.get(key);
    if (running) return running;
    const started = this.renewNow(key).finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, started);
    return started;
  }

  /** Arrêt du bridge : les renouvellements en cours sont interrompus. */
  abort(): void {
    this.controller.abort();
  }

  private async renewNow(key: string): Promise<RenewalResult> {
    const { credentials, tokens, clock, health, logger } = this.deps;
    const credential = credentials.get(key);
    if (credential?.kind !== "oauth") return { status: "failed", reason: "none" };
    if (credential.refreshToken === undefined) {
      return { status: "failed", reason: "no_refresh_token" };
    }
    let issued;
    try {
      issued = await tokens.refresh(
        {
          tokenEndpoint: credential.authorizationServer.tokenEndpoint,
          clientId: credential.client.clientId,
          ...(credential.client.clientSecret === undefined
            ? {}
            : { clientSecret: credential.client.clientSecret }),
          refreshToken: credential.refreshToken,
          resource: credential.resource,
        },
        this.controller.signal,
      );
    } catch (err) {
      logger.error(`renouvellement OAuth : échec (${err instanceof Error ? err.name : "erreur"})`);
      return { status: "failed", reason: "unavailable" };
    }
    if (!issued.ok) return { status: "failed", reason: issued.reason };
    const renewed = renewedOAuthCredential(credential, { token: issued.tokens, now: clock.now() });
    if (!renewed.ok) return { status: "failed", reason: "rejected" };
    // Un identifiant rangé entre-temps (nouvelle liaison) est plus récent : il n'est pas écrasé.
    const current = credentials.get(key);
    if (current !== credential) {
      return current?.kind === "oauth"
        ? { status: "renewed", credential: current }
        : { status: "failed", reason: "none" };
    }
    try {
      credentials.set(key, renewed.credential);
    } catch (err) {
      // Le jeton renouvelé sert à cette session ; seule sa conservation a échoué.
      logger.error(
        `renouvellement OAuth : enregistrement impossible (${err instanceof Error ? err.name : "erreur"})`,
      );
    }
    if (health.get(key) === "expired") health.clear(key);
    return { status: "renewed", credential: renewed.credential };
  }
}

/** L'outil chargé avec le jeton d'accès à jour (`headers.Authorization`). */
function withBearer(tool: LoadedTool, credential: OAuthCredential): LoadedTool {
  return tool.launch.kind === "remote"
    ? { ...tool, launch: { ...tool.launch, headers: bearerHeadersOf(credential) } }
    : tool;
}
