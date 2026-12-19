import { AuthRejection } from "../domain/sessions/auth-rejection";
import type { AccountRow, ClaudeAccountProbe } from "./ports/claude-account-probe";
import type { ClaudeAuthHealth } from "./ports/claude-auth-health";
import type { Logger } from "./ports/logger";

/**
 * Retient « authentification refusée » (#216) : à un échec `not_signed_in`, lit le compte courant
 * et le garde comme refusé ; `CheckClaudeSignIn` répond `signed_out` tant que ce compte n'a pas
 * changé ou qu'une session n'a pas réussi. Jamais d'erreur levée.
 */
export class ClaudeAuthStatus implements ClaudeAuthHealth {
  private readonly rejection = new AuthRejection();

  constructor(
    private readonly probe: ClaudeAccountProbe,
    private readonly logger: Logger,
  ) {}

  async rejected(): Promise<void> {
    try {
      this.rejection.remember(await this.probe.readAccount());
    } catch {
      this.logger.error("[claude] compte illisible après un refus d'authentification");
      this.rejection.rememberUnreadable();
    }
  }

  accepted(): void {
    this.rejection.forget();
  }

  /** Vrai si l'authentification de ce compte a été refusée et qu'il n'a pas changé depuis. */
  isRejected(account: AccountRow): boolean {
    return this.rejection.rejects(account);
  }
}
