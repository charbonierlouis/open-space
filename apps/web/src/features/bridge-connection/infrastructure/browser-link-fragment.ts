import type { LinkFragment } from "../application/ports";

/** Sous-ensemble de `window` utilisé pour lire puis effacer le fragment. */
export interface FragmentWindow {
  location: { hash: string };
  history: { replaceState(state: unknown, title: string, url: string): void };
}

/**
 * Fragment de l'adresse du navigateur. `take()` lit `location.hash` puis remplace l'entrée de
 * l'onglet par `/relier` (sans fragment) : le code n'y reste pas. Une seule lecture par instance ;
 * la fenêtre n'est résolue qu'au premier appel (elle n'existe pas au rendu serveur).
 */
export class BrowserLinkFragment implements LinkFragment {
  private taken = false;

  constructor(private readonly resolveWindow: () => FragmentWindow = () => window) {}

  take(): string {
    if (this.taken) return "";
    this.taken = true;
    const win = this.resolveWindow();
    const hash = win.location.hash;
    win.history.replaceState(null, "", "/relier");
    return hash;
  }
}
