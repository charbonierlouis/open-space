/** Journal de la coque (fichier dans le dossier des journaux). */
export interface Logger {
  info(line: string): void;
  error(message: string, cause?: unknown): void;
}
