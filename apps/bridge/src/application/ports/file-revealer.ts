/** Ouvre l'explorateur de fichiers de l'ordinateur sur un fichier (« Voir dans le dossier »). */
export interface FileRevealer {
  /** `file` : chemin réel, déjà validé. `unavailable` : aucun explorateur utilisable. */
  reveal(file: string): Promise<"revealed" | "unavailable">;
}
