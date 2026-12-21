import {
  canLogInClaudeConnector,
  type ClaudeConnectorLoginFailureReason,
} from "@open-space/shared/domain";
import { ConnectorLoginThrottle } from "../domain/connectors/login-throttle";
import { isTerminalSafeConnectorName } from "../domain/connectors/terminal-safe-name";
import type { ListConnectors } from "./list-connectors";
import {
  ClaudeConnectorLoginError,
  type ClaudeConnectorLogin,
} from "./ports/claude-connector-login";
import type { Clock } from "./ports/clock";
import type { Logger } from "./ports/logger";
import type { Scheduler } from "./ports/scheduler";

/** Sans signal de fermeture du terminal, la liste est relue après ce délai. */
export const CONNECTOR_LOGIN_REFRESH_DELAY_MS = 60_000;

export type ConnectorLoginResult =
  | { type: "connector.login_started"; name: string }
  | {
      type: "connector.login_failed";
      name: string;
      reason: ClaudeConnectorLoginFailureReason;
    };

export interface LoginConnectorDeps {
  list: Pick<ListConnectors, "execute" | "find">;
  login: ClaudeConnectorLogin;
  clock: Clock;
  scheduler: Scheduler;
  logger: Logger;
}

/**
 * « Se connecter » à un connecteur Claude Code (`connector.login`, D6) : le nom doit figurer dans la
 * DERNIÈRE liste et permettre la connexion (`canLogInClaudeConnector`) ; un vrai terminal exécute
 * alors `claude mcp login <nom>`. « Démarré » dit seulement que le terminal est ouvert : la liste est
 * relue à sa fermeture (ou après un délai) et diffusée. Anti-rafale par nom et un seul terminal ouvert à la fois. Ne rejette jamais.
 */
export class LoginConnector {
  private readonly throttle = new ConnectorLoginThrottle();

  constructor(private readonly deps: LoginConnectorDeps) {}

  async execute(name: string): Promise<ConnectorLoginResult> {
    const { list, login, clock, logger } = this.deps;
    const fail = (reason: ClaudeConnectorLoginFailureReason): ConnectorLoginResult => ({
      type: "connector.login_failed",
      name,
      reason,
    });
    const connector = list.find(name);
    if (connector === undefined) return fail("unknown_connector");
    if (!canLogInClaudeConnector(connector)) return fail("not_loginable");
    // Un nom que le terminal ne peut pas porter sans risque n'est jamais passé à une ligne de commande.
    if (!isTerminalSafeConnectorName(name)) return fail("failed");
    const started: ConnectorLoginResult = { type: "connector.login_started", name };
    if (!this.throttle.allows(name, clock.now())) return started;
    // Un seul terminal de connexion à la fois : ouvrir celui-ci sans fermer l'autre serait trompeur.
    if (this.throttle.terminalOpen(clock.now())) return fail("failed");
    this.throttle.recordLaunch(name, clock.now());
    try {
      const { closed } = await login.start(name);
      closed?.then(
        () => this.throttle.release(),
        () => this.throttle.release(),
      );
      this.refreshLater(closed);
      return started;
    } catch (error) {
      this.throttle.forget(name);
      if (error instanceof ClaudeConnectorLoginError) return fail(error.reason);
      logger.error(
        `[connecteurs] ouverture du terminal de connexion impossible (${error instanceof Error ? error.name : "erreur"})`,
      );
      return fail("failed");
    }
  }

  /** Relit la liste à la fermeture du terminal, ou une fois le délai écoulé sans signal. */
  private refreshLater(closed: Promise<void> | undefined): void {
    const refresh = () => void this.deps.list.execute({ refresh: true });
    if (closed === undefined)
      this.deps.scheduler.schedule(CONNECTOR_LOGIN_REFRESH_DELAY_MS, refresh);
    else closed.then(refresh, refresh);
  }
}
