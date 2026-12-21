/** Résolution d'un nom de programme en chemin absolu, dans le `PATH` de l'ordinateur. */
export interface ProgramResolver {
  /**
   * Chemin absolu de l'exécutable `program` (nom nu), `null` s'il est introuvable. N'examine que
   * les entrées ABSOLUES du `PATH` : jamais le dossier courant (qui est le projet de la tâche).
   */
  resolve(program: string): string | null;
  /** Ce chemin ABSOLU désigne-t-il un fichier ordinaire exécutable ? Faux s'il n'existe pas. */
  isExecutableFile(absolutePath: string): boolean;
}
