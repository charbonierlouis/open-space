const MAX_SUMMARY_LENGTH = 120;

/** Texte sur une ligne (blancs condensés), tronqué à `MAX_SUMMARY_LENGTH` caractères. */
export function shortenSummary(text: string): string {
  const oneLine = text.replace(/\s+/g, " ").trim();
  return oneLine.length > MAX_SUMMARY_LENGTH ? `${oneLine.slice(0, MAX_SUMMARY_LENGTH)}…` : oneLine;
}

/** Résumé court (un champ saillant) de l'entrée d'un outil : sa cible (fichier, commande, motif…). */
export function summarizeToolInput(input: unknown): string {
  if (typeof input !== "object" || input === null) return "";
  const record = input as Record<string, unknown>;
  for (const key of ["file_path", "path", "notebook_path", "command", "pattern", "url"]) {
    const value = record[key];
    if (typeof value === "string" && value !== "") return shortenSummary(value);
  }
  return "";
}
