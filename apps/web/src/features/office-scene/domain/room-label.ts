/** Longueur maximale (en caractères) du nom affiché sur une pièce, ellipse comprise. */
export const MAX_LABEL_LENGTH = 28;

/** Texte de l'étiquette d'une pièce : nom épuré, coupé par caractères entiers (pas d'emoji tronqué). */
export function roomLabelText(name: string): string {
  const chars = [...name.trim()];
  if (chars.length <= MAX_LABEL_LENGTH) return chars.join("");
  return `${chars.slice(0, MAX_LABEL_LENGTH - 1).join("")}…`;
}
