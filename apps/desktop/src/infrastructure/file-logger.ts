import { appendFileSync, mkdirSync, renameSync, statSync } from "node:fs";
import path from "node:path";
import type { Logger } from "../application/ports/logger";

export interface FileLoggerOptions {
  /** Fichier des journaux (sous `app.getPath("logs")`). */
  file: string;
  /** Horloge, réglable pour les tests. */
  now?: () => Date;
  /** Taille au-delà de laquelle le fichier est archivé (`.old`) au démarrage. */
  maxBytes?: number;
}

export const DEFAULT_MAX_LOG_BYTES = 5 * 1024 * 1024;

/** Retours à la ligne et séquences de contrôle remplacés : une ligne reste une ligne. */
function neutralize(text: string): string {
  return Array.from(text, (char) => {
    const code = char.charCodeAt(0);
    return code < 0x20 || (code >= 0x7f && code <= 0x9f) ? " " : char;
  }).join("");
}

/** Adapter du port `Logger` : ajoute des lignes horodatées à un fichier, sans jamais lever. */
export class FileLogger implements Logger {
  private readonly now: () => Date;

  constructor(private readonly options: FileLoggerOptions) {
    this.now = options.now ?? (() => new Date());
    this.rotateIfTooBig();
  }

  info(line: string): void {
    this.write("INFO", line);
  }

  error(message: string, cause?: unknown): void {
    const detail =
      cause === undefined ? "" : ` ${cause instanceof Error ? cause.message : String(cause)}`;
    this.write("ERROR", `${message}${detail}`);
  }

  private write(level: string, text: string): void {
    const line = `${this.now().toISOString()} ${level} ${neutralize(text)}\n`;
    try {
      mkdirSync(path.dirname(this.options.file), { recursive: true });
      appendFileSync(this.options.file, line, { mode: 0o600 });
    } catch {
      // Un journal illisible ne doit jamais arrêter la coque.
    }
  }

  private rotateIfTooBig(): void {
    try {
      const { size } = statSync(this.options.file);
      if (size > (this.options.maxBytes ?? DEFAULT_MAX_LOG_BYTES)) {
        renameSync(this.options.file, `${this.options.file}.old`);
      }
    } catch {
      // Pas encore de fichier : rien à archiver.
    }
  }
}
