import type { Logger } from "../application/ports/logger";

/** Journal en mémoire. */
export class FakeLogger implements Logger {
  readonly infos: string[] = [];
  readonly errors: string[] = [];

  info(line: string): void {
    this.infos.push(line);
  }

  error(message: string): void {
    this.errors.push(message);
  }
}
