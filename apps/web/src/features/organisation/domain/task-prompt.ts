import type { Task } from "./task";

// Briques communes aux prompts (tâche seule : `taskPrompt`, étape de workflow : `stepPrompt`).

/** Une ligne qui a la forme d'un marqueur : `--- … ---` (indentation et espaces de fin tolérés). */
const MARKER_SHAPED = /^\s*---\s+\S.*\S\s+---\s*$/;
const LINE_BREAK = /\r\n|[\n\r\v\f\u0085\u2028\u2029]/;

/**
 * Neutralise dans un contenu (retour, résultat du modèle) toute ligne qui ressemble à un marqueur
 * de bloc, début ou fin : elle est précédée d'une barre oblique inverse et ne peut plus refermer
 * (ou rouvrir) un bloc. Les sauts de ligne sont normalisés en `\n`. Le reste du texte, règles
 * horizontales `---` comprises, est inchangé.
 */
export function neutralizeMarkers(content: string): string {
  return content
    .split(LINE_BREAK)
    .map((line) => (MARKER_SHAPED.test(line) ? `\\${line.trimStart()}` : line))
    .join("\n");
}

/**
 * Le titre, puis (si elle n'est pas vide) une ligne vide et la description. Une consigne reformulée
 * par le CEO (#88) remplace la description dans le prompt ; la description de l'utilisateur, elle,
 * reste intacte dans la tâche.
 */
export function composeTaskText(
  task: Pick<Task, "title" | "description"> & Partial<Pick<Task, "ceoDecision">>,
): string {
  const description = task.ceoDecision?.reformulatedPrompt ?? task.description;
  return description.trim() === "" ? task.title : `${task.title}\n\n${description}`;
}
