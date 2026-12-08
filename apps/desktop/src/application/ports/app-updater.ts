/** Résultat de la préparation d'une mise à jour de l'application (recherche puis téléchargement). */
export type AppUpdatePreparation =
  | { kind: "up_to_date" }
  /** Téléchargée et prête à être installée (`version` : semver `X.Y.Z`). */
  | { kind: "ready"; version: string }
  | { kind: "failed" };

/** Mise à jour de l'application de bureau (flux de publication choisi par #81). */
export interface AppUpdater {
  /** Cherche puis télécharge une mise à jour ; `onProgress` reçoit un pourcentage de 0 à 100. */
  prepare(onProgress: (percent: number) => void): Promise<AppUpdatePreparation>;
  /** Installe la mise à jour préparée et relance l'application. */
  quitAndInstall(): void;
}
