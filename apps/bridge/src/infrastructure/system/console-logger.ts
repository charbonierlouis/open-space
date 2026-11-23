import type { Logger } from "../../application/ports/logger";

/** Journal sur la console (`stdout` pour les infos, `stderr` pour les erreurs). */
export class ConsoleLogger implements Logger {
  info(line: string): void {
    console.log(line);
  }

  error(message: string): void {
    console.error(message);
  }
}
