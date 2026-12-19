import type { ClaudeAuthHealth } from "../application/ports/claude-auth-health";

/** Mémoire d'authentification en mémoire : compte les refus et les succès signalés. */
export class FakeClaudeAuthHealth implements ClaudeAuthHealth {
  rejections = 0;
  acceptances = 0;

  rejected(): Promise<void> {
    this.rejections += 1;
    return Promise.resolve();
  }

  accepted(): void {
    this.acceptances += 1;
  }
}
