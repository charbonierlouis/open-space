import type { ClaudeLoginFailureReason } from "@open-space/shared/domain";
import { ClaudeLoginThrottle } from "../domain/sessions/claude-login-throttle";
import type { ClaudeLogin } from "./ports/claude-login";
import { ClaudeLoginError } from "./ports/claude-login";
import type { Clock } from "./ports/clock";
import type { Logger } from "./ports/logger";

export type ClaudeLoginResult =
  | { type: "claude.login_started" }
  | { type: "claude.login_failed"; reason: ClaudeLoginFailureReason };

const STARTED: ClaudeLoginResult = { type: "claude.login_started" };

/**
 * Lance la connexion à Claude sur l'ordinateur (#216). « Démarré » dit seulement qu'un terminal est
 * ouvert ; le résultat se lit ensuite avec `claude.check`. Une demande répétée de près (ou
 * simultanée) ne rouvre pas de terminal. Ne rejette jamais ; la cause d'une panne inattendue reste
 * dans le journal.
 */
export class StartClaudeLogin {
  private readonly throttle = new ClaudeLoginThrottle();
  private inFlight: Promise<ClaudeLoginResult> | undefined;

  constructor(private readonly deps: { login: ClaudeLogin; clock: Clock; logger: Logger }) {}

  execute(): Promise<ClaudeLoginResult> {
    if (this.inFlight) return this.inFlight;
    if (!this.throttle.allows(this.deps.clock.now())) return Promise.resolve(STARTED);
    this.throttle.recordLaunch(this.deps.clock.now());
    this.inFlight = this.launch().finally(() => {
      this.inFlight = undefined;
    });
    return this.inFlight;
  }

  private async launch(): Promise<ClaudeLoginResult> {
    try {
      await this.deps.login.start();
      return STARTED;
    } catch (error) {
      this.throttle.forget();
      if (error instanceof ClaudeLoginError) {
        return { type: "claude.login_failed", reason: error.reason };
      }
      this.deps.logger.error("[claude] ouverture du terminal de connexion impossible", error);
      return { type: "claude.login_failed", reason: "no_terminal" };
    }
  }
}
