/**
 * Contenu d'une skill tel que copié dans le plugin de session (#209) : défense en profondeur, pour
 * qu'un `SKILL.md` ne puisse ni approuver d'outils ni exécuter de commande à lui seul.
 */

/** Champs de l'en-tête conservés (liste blanche) ; `allowed-tools`, `hooks`, `model`… sont retirés. */
const KEPT_FIELDS = new Set(["description"]);

/**
 * Neutralise les commandes exécutées au chargement d'une skill : `` !`cmd` `` (n'importe où) devient
 * ``! `cmd` `` et un bloc ```` ```! ```` devient ```` ``` ! ```` : le texte reste lisible, mais n'est plus
 * reconnu comme une commande à exécuter.
 */
export function neutralizeLoadTimeCommands(text: string): string {
  return text.replace(/!`/g, "! `").replace(/(`{3,})!/g, "$1 !");
}

/** Une ligne de continuation (indentée ou vide) appartient au champ qui la précède. */
const isContinuation = (line: string) => /^\s/.test(line);

/**
 * Réécrit `SKILL.md` : en-tête réduit à `name` (toujours le nom du dossier) et `description`, commandes de chargement neutralisées dans tout le texte. Fonction pure ; fins de ligne
 * normalisées en `\n`. Un en-tête jamais refermé est lu en entier comme en-tête (aucun corps).
 */
export function rewriteSkillText(text: string, folderName: string): string {
  const lines = text.split(/\r?\n/);
  const opens = lines[0]?.trim() === "---";
  const found = opens ? lines.findIndex((l, i) => i > 0 && l.trim() === "---") : -1;
  // En-tête jamais refermé : tout est lu comme en-tête (liste blanche) et il n'y a pas de corps.
  const closing = opens && found < 0 ? lines.length : found;
  const header = opens ? lines.slice(1, closing) : [];
  const body = opens ? (found < 0 ? [""] : lines.slice(closing + 1)) : lines;

  const kept: string[] = [];
  let keeping = false;
  for (const line of header) {
    if (!isContinuation(line)) {
      const key = /^([A-Za-z0-9_-]+)\s*:/.exec(line)?.[1];
      keeping = key !== undefined && KEPT_FIELDS.has(key);
    }
    if (keeping) kept.push(line);
  }
  // `name` est toujours celui du dossier (jamais une valeur du fichier) : seul champ d'identité.
  return neutralizeLoadTimeCommands(
    ["---", `name: ${folderName}`, ...kept, "---", ...body].join("\n"),
  );
}
