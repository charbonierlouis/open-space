/** Projets de l'ordinateur tels que le formulaire « Construire une pièce » les propose. */
export type ProjectListing =
  /** Noms de dossiers (relatifs à la racine des espaces de travail) ; `truncated` : la liste est coupée. */
  | { readonly status: "listed"; readonly names: readonly string[]; readonly truncated: boolean }
  /** Ordinateur non relié, ou réponse absente ou illisible : saisie libre en repli. */
  | { readonly status: "unavailable" };

/**
 * Port : les projets que l'ordinateur propose. La réponse est un instantané : chaque appel demande
 * une liste fraîche. Jamais d'exception : un échec est « unavailable ».
 */
export interface ProjectCatalogue {
  list(): Promise<ProjectListing>;
}
