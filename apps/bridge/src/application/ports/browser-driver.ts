import type { ElementFacts } from "../../domain/browser/element-facts";

/** Image de la page renvoyée à l'agent. */
export interface BrowserScreenshot {
  /** Données encodées en base64, sans préfixe `data:`. */
  data: string;
  mediaType: "image/jpeg" | "image/png";
}

/** Image de la page : JPEG encodé en base64 (sans préfixe `data:`) et ses dimensions en pixels. */
export interface BrowserFrameImage {
  data: string;
  width: number;
  height: number;
}

/**
 * État d'une page à transférer dans une autre fenêtre (prise de main) : URL courante et état de
 * stockage (cookies, stockage local). Opaque pour le cas d'usage ; confidentiel, jamais journalisé.
 */
export interface BrowserPageState {
  url: string;
  storage: unknown;
}

export interface BrowserLaunchOptions {
  /** Exécutable à lancer (chemin détecté par `BrowserLocator`). */
  executable: string;
  /**
   * Domaines où la navigation de premier niveau est libre (absent : tous). Filet : une navigation
   * hors liste que l'agent n'a pas fait approuver est interceptée et refusée.
   */
  allowedDomains?: readonly string[];
  /** Fenêtre VISIBLE sur l'ordinateur (prise de main) au lieu d'un navigateur sans fenêtre. */
  visible?: boolean;
  /** État à restaurer à l'ouverture (cookies, stockage, URL) : sans lui, contexte neuf et vide. */
  restore?: BrowserPageState;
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
  /**
   * Démarre le flux d'images de la page (JPEG, 1280 × 800 au plus, qualité d'environ 60) : `onFrame`
   * reçoit chaque image, à un rythme que le navigateur choisit (le cas d'usage borne la cadence par
   * connexion). N'est appelé que tant qu'au moins une connexion regarde. Sans effet s'il est déjà démarré.
   */
  startFrames(onFrame: (frame: BrowserFrameImage) => void): Promise<void>;
  /** Arrête le flux d'images (aucune capture ensuite) ; sans effet s'il n'est pas démarré. */
  stopFrames(): Promise<void>;
  /** Image de la page à l'instant même (pour qui commence à regarder une page qui ne change pas). */
  captureFrame(): Promise<BrowserFrameImage>;
  /**
   * Mode « utilisateur aux commandes » (prise de main) : les règles de navigation de l'agent (domaines,
   * envois de formulaire…) ne s'appliquent plus à ce que fait l'utilisateur dans sa fenêtre. Désactivé
   * à la reprise : les règles de l'agent sont ré-armées, sans que les hôtes visités soient approuvés.
   */
  setUserInControl(on: boolean): void;
  /** État de la page, pour l'ouvrir dans une fenêtre visible (prise de main). */
  saveState(): Promise<BrowserPageState>;
  /** Ferme le navigateur (processus et profil temporaire). Les actions en cours échouent aussitôt. */
  close(): Promise<void>;
}

export interface BrowserDriver {
  launch(options: BrowserLaunchOptions): Promise<BrowserPage>;
}
