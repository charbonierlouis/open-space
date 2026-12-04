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
  /**
   * Approuve l'hôte de cette URL pour la SESSION du navigateur (accord de l'utilisateur) : les
   * navigations de premier niveau vers cet hôte exact ne sont plus filtrées jusqu'à la fermeture.
   * (Même portée que `navigate`, qui approuve l'hôte demandé.)
   */
  allowNavigationTo(url: string): void;
  /**
   * Autorise UN envoi de formulaire (navigation de premier niveau autre que GET) pendant la
   * prochaine action : accord ponctuel de l'utilisateur, consommé une fois (ou à la fin de l'action).
   * Sans cela, toute navigation non GET est refusée, qu'un script ou un clic la déclenche.
   */
  allowNextSubmission(): void;
  /** Donne le focus à l'élément (certains champs changent de type au focus). */
  focus(ref: string): Promise<void>;
  /** Appelé quand le navigateur disparaît SANS que `close()` l'ait demandé (processus tué, fermé…). */
  onClosed(listener: () => void): void;
  /**
   * Avis de la page depuis le dernier appel, rédigés par le bridge (téléchargement annulé,
   * navigation bloquée…) : rapportés à l'agent pour qu'il ne s'obstine pas.
   */
  takeNotices(): string[];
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
