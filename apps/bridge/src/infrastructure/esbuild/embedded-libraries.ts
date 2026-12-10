import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Où se trouvent les bibliothèques embarquées par le bridge (React, recharts, Tailwind…) : toujours
// celles de son installation, jamais celles d'un projet de l'utilisateur.

const require = createRequire(import.meta.url);

/** Dans l'application de bureau, les fichiers lus par esbuild (binaire natif) sont hors de l'archive asar. */
export function outOfAsar(file: string): string {
  return file.replace(/([\\/])app\.asar(?=[\\/]|$)/, "$1app.asar.unpacked");
}

/**
 * Dossier d'où esbuild résout les bibliothèques admises : celui de ce module, dont les ancêtres
 * portent le `node_modules` du bridge (ou de l'application de bureau). Jamais un dossier du projet.
 */
export function librariesResolveDir(): string {
  return outOfAsar(path.dirname(fileURLToPath(import.meta.url)));
}

/** Dossier du paquet `tailwindcss` embarqué (feuilles de style du thème, de la base et des utilitaires). */
export function tailwindPackageDir(): string {
  return path.dirname(require.resolve("tailwindcss/package.json"));
}
