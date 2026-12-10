import { readFile } from "node:fs/promises";
import path from "node:path";
import { compile } from "tailwindcss";
import { tailwindPackageDir } from "./embedded-libraries";

// Tailwind compilé localement à partir des classes écrites dans le composant : aucun réseau, aucun
// fichier du projet (la configuration, les sources et les plugins du projet ne sont jamais lus).

/**
 * Plafonds : Tailwind s'exécute sur le fil principal du bridge, sans pouvoir être interrompu. On borne
 * donc son travail (nombre de classes candidates) et son résultat (taille de la feuille) plutôt que
 * de l'isoler dans un Worker (le bridge est un seul fichier empaqueté, sans fichier de Worker).
 */
export const MAX_CLASS_CANDIDATES = 4000;
const MAX_CANDIDATE_LENGTH = 100;
export const MAX_TAILWIND_CSS_BYTES = 256 * 1024;

/** La feuille générée dépasse `MAX_TAILWIND_CSS_BYTES`. */
export class TailwindOutputTooLarge extends Error {
  constructor() {
    super("feuille de style trop volumineuse");
  }
}

/** Mots du texte qui pourraient être des classes (au plus `MAX_CLASS_CANDIDATES`) ; Tailwind ignore les autres. */
export function classCandidates(source: string): string[] {
  const words = new Set<string>();
  for (const word of source.split(/[\s"'`]+/)) {
    if (word.length > 0 && word.length <= MAX_CANDIDATE_LENGTH) {
      words.add(word);
      if (words.size >= MAX_CLASS_CANDIDATES) break;
    }
  }
  return [...words];
}

/** Vrai si `file` est `root` ou se trouve dessous (un autre lecteur Windows est dehors). */
export function isWithin(
  root: string,
  file: string,
  pathApi: Pick<typeof path, "relative" | "isAbsolute"> = path,
): boolean {
  const relative = pathApi.relative(root, file);
  return !relative.startsWith("..") && !pathApi.isAbsolute(relative);
}

/** Feuille de style (thème, base, utilitaires) limitée aux classes du composant. */
export async function tailwindCssFor(source: string): Promise<string> {
  const root = tailwindPackageDir();
  const compiler = await compile('@import "tailwindcss";', {
    base: root,
    // Seules les feuilles du paquet embarqué se chargent : `tailwindcss` et ses fichiers voisins.
    loadStylesheet: async (id, base) => {
      const file = id === "tailwindcss" ? path.join(root, "index.css") : path.resolve(base, id);
      if (!isWithin(root, file)) throw new Error("feuille de style refusée");
      return { path: file, base: path.dirname(file), content: await readFile(file, "utf8") };
    },
  });
  const css = compiler.build(classCandidates(source));
  if (Buffer.byteLength(css, "utf8") > MAX_TAILWIND_CSS_BYTES) throw new TailwindOutputTooLarge();
  return css;
}
