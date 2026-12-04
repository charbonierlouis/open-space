import { chmodSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

/** Dossier réservé à l'utilisateur (0700), créé au besoin et resserré s'il existe déjà trop ouvert. */
export function ensurePrivateDirectory(directory: string): void {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  chmodSync(directory, 0o700);
}

let counter = 0;

/**
 * Écrit un fichier réservé à l'utilisateur (0600) de façon atomique : écriture dans un fichier
 * temporaire déjà en 0600 puis renommage, donc jamais lisible par d'autres, même brièvement.
 */
export function writePrivateFile(file: string, content: string): void {
  ensurePrivateDirectory(path.dirname(file));
  counter += 1;
  const temporary = `${file}.${process.pid}-${counter}.tmp`;
  try {
    writeFileSync(temporary, content, { mode: 0o600 });
    chmodSync(temporary, 0o600);
    renameSync(temporary, file);
  } catch (err) {
    rmSync(temporary, { force: true });
    throw err;
  }
}
