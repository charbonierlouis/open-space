import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Où se trouvent les bibliothèques embarquées par le bridge (React, recharts, Tailwind…) : toujours
// celles de son installation, jamais celles d'un projet de l'utilisateur.

const require = createRequire(import.meta.url);

/**
 * Dans l'application de bureau, les fichiers lus par le binaire natif d'esbuild sont hors de l'archive
 * asar. Le binaire lui-même est désigné par `ESBUILD_BINARY_PATH` (voir la coque de bureau).
 */
export function outOfAsar(file: string): string {
  return file.replace(/([\\/])app\.asar(?=[\\/]|$)/, "$1app.asar.unpacked");
}

/** Plus proche dossier existant, `dir` compris (esbuild exige un dossier de résolution qui existe). */
export function existingAncestor(dir: string, exists: (dir: string) => boolean): string {
  let current = dir;
  while (!exists(current)) {
    const parent = path.dirname(current);
    if (parent === current) return current;
    current = parent;
  }
  return current;
}

/**
 * Dossier d'où esbuild résout les bibliothèques admises : celui de ce module (hors asar), ou son plus
 * proche ancêtre existant (`app.asar.unpacked/dist` n'existe pas, `app.asar.unpacked` oui), dont les
 * ancêtres portent le `node_modules` du bridge ou de l'application de bureau. Jamais un dossier du projet.
 */
export function librariesResolveDir(): string {
  return existingAncestor(outOfAsar(path.dirname(fileURLToPath(import.meta.url))), existsSync);
}

/** Dossier du paquet `tailwindcss` embarqué (feuilles de style du thème, de la base et des utilitaires). */
export function tailwindPackageDir(): string {
  return path.dirname(require.resolve("tailwindcss/package.json"));
}
