export const COPY_MESSAGES = {
  copied: "Copié",
  manual: "Sélectionné : copiez avec Ctrl/Cmd+C",
} as const;

export type CopyOutcome = keyof typeof COPY_MESSAGES;

/** Copie via l'écriture fournie (Clipboard API) ; `manual` quand elle manque ou échoue (repli : sélection). */
export async function copyToClipboard(
  text: string,
  write: ((text: string) => Promise<void>) | undefined,
): Promise<CopyOutcome> {
  if (!write) return "manual";
  try {
    await write(text);
    return "copied";
  } catch {
    return "manual";
  }
}
