import { signInOf, type ClaudeSignIn } from "../domain/sessions/claude-sign-in";
import type { ClaudeAccountProbe } from "./ports/claude-account-probe";
import type { Logger } from "./ports/logger";

export type ClaudeSignInCheck = ClaudeSignIn | "unknown";

/**
 * Contrôle léger de l'identification Claude (#157) : un seul à la fois, chaque appel relit le compte
 * (la reconnexion doit se voir). Toute erreur donne `unknown`, journalisée sans détail (le message
 * d'une erreur du SDK pourrait contenir des données sensibles). Jamais d'erreur levée.
 */
export class CheckClaudeSignIn {
  private inFlight: Promise<ClaudeSignInCheck> | undefined;

  constructor(
    private readonly probe: ClaudeAccountProbe,
    private readonly logger: Logger,
  ) {}

  execute(): Promise<ClaudeSignInCheck> {
    this.inFlight ??= this.query().finally(() => {
      this.inFlight = undefined;
    });
    return this.inFlight;
  }

  private async query(): Promise<ClaudeSignInCheck> {
    try {
      return signInOf(await this.probe.readAccount());
    } catch {
      this.logger.error("[claude] contrôle de la session impossible : état inconnu");
      return "unknown";
    }
  }
}
