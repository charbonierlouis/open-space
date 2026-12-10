import { readFile } from "node:fs/promises";
import path from "node:path";
import { compile } from "tailwindcss";
import { tailwindPackageDir } from "./embedded-libraries";

// Tailwind compilé localement à partir des classes écrites dans le composant : aucun réseau, aucun
// fichier du projet (la configuration, les sources et les plugins du projet ne sont jamais lus).

/** Mots du texte qui pourraient être des classes ; Tailwind ignore ceux qui n'en sont pas. */
export function classCandidates(source: string): string[] {
  const words = new Set<string>();
  for (const word of source.split(/[\s"'`]+/)) {
    if (word.length > 0 && word.length <= 200) words.add(word);
  }
  return [...words];
}

/** Feuille de style (thème, base, utilitaires) limitée aux classes du composant. */
export async function tailwindCssFor(source: string): Promise<string> {
  const root = tailwindPackageDir();
  const compiler = await compile('@import "tailwindcss";', {
    base: root,
    // Seules les feuilles du paquet embarqué se chargent : `tailwindcss` et ses fichiers voisins.
    loadStylesheet: async (id, base) => {
      const file = id === "tailwindcss" ? path.join(root, "index.css") : path.resolve(base, id);
      if (path.relative(root, file).startsWith("..")) throw new Error("feuille de style refusée");
      return { path: file, base: path.dirname(file), content: await readFile(file, "utf8") };
    },
  });
  return compiler.build(classCandidates(source));
}
