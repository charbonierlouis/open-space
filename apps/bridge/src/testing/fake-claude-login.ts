import type { ClaudeLogin } from "../application/ports/claude-login";

/** Faux port de connexion à Claude : compte les lancements, échoue avec l'erreur donnée. */
export class FakeClaudeLogin implements ClaudeLogin {
  starts = 0;
  /** Si défini, `start` rejette avec cette erreur. */
  failure: unknown;

  start(): Promise<void> {
    this.starts += 1;
    return this.failure === undefined ? Promise.resolve() : Promise.reject(this.failure);
  }
}
