import type { Logger } from "../application/ports/logger";

/** Journal en mémoire. */
export class FakeLogger implements Logger {
  readonly infos: string[] = [];
  readonly errors: string[] = [];
  /** Causes transmises avec les erreurs (même indice que `errors`). */
  readonly causes: unknown[] = [];

  info(line: string): void {
    this.infos.push(line);
  }

  error(message: string, cause?: unknown): void {
    this.errors.push(message);
    this.causes.push(cause);
  }
}
