import type { ElementFacts } from "../../domain/browser/element-facts";

/** Image de la page renvoyée à l'agent. */
export interface BrowserScreenshot {
  /** Données encodées en base64, sans préfixe `data:`. */
  data: string;
  mediaType: "image/jpeg" | "image/png";
}

export interface BrowserLaunchOptions {
  /** Exécutable à lancer (chemin détecté par `BrowserLocator`). */
  executable: string;
  /**
   * Domaines où la navigation de premier niveau est libre (absent : tous). Filet : une navigation
   * hors liste que l'agent n'a pas fait approuver est interceptée et refusée.
   */
  allowedDomains?: readonly string[];
}

/**
 * Navigateur d'UNE session d'agent : un processus, un profil temporaire, un contexte isolé sans état
 * (ni cookies, ni stockage), aucune permission du navigateur. Les valeurs venant de la page sont non
 * fiables.
 */
export interface BrowserPage {
  /** URL courante, brute (à rendre affichable avant toute émission). */
  currentUrl(): string;
  /** Ouvre une URL `http(s):` déjà jugée par la politique. */
  navigate(url: string): Promise<void>;
  /** Faits sur l'élément désigné par sa référence du dernier `snapshot`, `undefined` s'il est introuvable. */
  inspect(ref: string): Promise<ElementFacts | undefined>;
  /** Autorise la prochaine navigation de premier niveau vers l'hôte de cette URL (accord de l'utilisateur). */
  allowNavigationTo(url: string): void;
  click(ref: string): Promise<void>;
  /** Saisit `text` ; `submit` valide par Entrée. La valeur ne doit jamais être journalisée. */
  type(ref: string, text: string, submit: boolean): Promise<void>;
  /** Arbre d'accessibilité de la page avec les références (`[ref=e2]`). */
  snapshot(): Promise<string>;
  screenshot(): Promise<BrowserScreenshot>;
  /** Ferme le navigateur (processus et profil temporaire). Les actions en cours échouent aussitôt. */
  close(): Promise<void>;
}

export interface BrowserDriver {
  launch(options: BrowserLaunchOptions): Promise<BrowserPage>;
}
