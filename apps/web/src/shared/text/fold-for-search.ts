/** Minuscules sans accents, pour chercher « eloise » et trouver « Éloïse ». */
export function foldForSearch(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("fr").trim();
}
