/** Ouvre une page dans le navigateur par défaut de l'ordinateur (ou par la coque de bureau). */
export interface SystemBrowserOpener {
  /** `url` : adresse https (ou http de bouclage) déjà construite. `unavailable` : aucun navigateur lancé. */
  open(url: string): Promise<"opened" | "unavailable">;
}
