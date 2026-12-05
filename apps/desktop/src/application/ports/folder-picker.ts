export interface FolderPicker {
  /** Fait choisir un dossier à l'utilisateur ; `null` s'il annule. */
  pick(current: string): Promise<string | null>;
}
