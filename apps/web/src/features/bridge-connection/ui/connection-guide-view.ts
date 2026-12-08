import { PAIRING_CODE_LENGTH } from "@open-space/shared/domain";
import { parsePairingInput } from "../domain/pairing";
import { isRestarting, type BridgeState } from "../domain/connection-state";

/**
 * Commande qui lance l'assistant (le programme local qui fait travailler les agents). Le paquet
 * n'étant pas publié, c'est la commande du dépôt : UNE seule constante à changer le jour de la
 * publication (`npx open-space-bridge`). C'est du code à copier, pas un libellé : elle échappe au
 * contrôle de vocabulaire du guide.
 */
export const ASSISTANT_COMMAND = "pnpm --filter open-space-bridge dev";

/** Textes du guide (aucun mot technique : « token », « bridge », « port », « appairage »). */
export const GUIDE_TEXT = {
  sideTitle: "Vos agents travaillent sur votre ordinateur.",
  reassurance:
    "Vos fichiers ne quittent jamais votre machine : Open Space ne fait qu'afficher ce que font vos agents.",
  step1Title: "Lancez l'assistant Open Space sur votre ordinateur",
  step1Help: "Dans le Terminal (Mac) ou PowerShell (Windows), à la racine du projet.",
  commandTip: "Astuce : la commande « pnpm dev » lance l'application et l'assistant ensemble.",
  copy: "Copier",
  showCode: "Afficher",
  hideCode: "Masquer",
  step2Title: "Recopiez le code qu'il affiche",
  codeLabel: "Recopiez le code affiché par l'assistant (ex. K7M-4QX)",
  codePlaceholder: "K7M-4QX",
  step3Title: "C'est prêt : embauchez votre première équipe",
  step3Help: "Le voyant passera au vert en haut de l'écran.",
  later: "Plus tard",
  start: "Commencer",
  safariHint:
    "Safari peut bloquer la liaison avec votre ordinateur depuis une page sécurisée (https). Utilisez Chrome ou Firefox, ou ouvrez l'application en local sur http://localhost:3000.",
} as const;

export const GUIDE_FOOTER_ACTIONS = { connect: "Relier", disconnect: "Déconnecter" } as const;

export type StatusTone = "ok" | "pending" | "problem" | "neutral";

export interface ConnectionStatusMessage {
  text: string;
  tone: StatusTone;
}

/**
 * Statut en direct, en langage simple. Le domaine ne distingue pas « ordinateur trouvé, en attente
 * du code » (la connexion est « en cours » de l'ouverture à la réponse) : ce message n'existe pas.
 * Le délai de la prochaine tentative n'est pas dans l'état non plus : « Nouvelle tentative
 * automatique… » sans durée.
 */
export function connectionStatus(
  state: BridgeState,
  context: { hasToken: boolean },
): ConnectionStatusMessage {
  switch (state.status) {
    case "connected":
      return { text: "Relié", tone: "ok" };
    case "connecting":
      return isRestarting(state)
        ? { text: "Redémarrage de l'assistant…", tone: "pending" }
        : { text: "Connexion en cours…", tone: "pending" };
    case "disconnected":
      return isRestarting(state)
        ? { text: "Redémarrage de l'assistant…", tone: "pending" }
        : { text: disconnectedText(state), tone: "problem" };
    case "rejected":
      return { text: rejectionText(state), tone: "problem" };
    case "update_required":
      return { text: "Une mise à jour de l'assistant est nécessaire.", tone: "problem" };
    case "idle":
      return context.hasToken
        ? { text: "Non relié : cliquez sur « Relier ».", tone: "neutral" }
        : { text: "Pas encore relié : suivez les trois étapes.", tone: "neutral" };
  }
}

/** Après ce nombre de tentatives sans succès, on oriente vers les réglages avancés. */
const REPEATED_FAILURE_ATTEMPTS = 3;

const ADVANCED_SETTINGS_HINT = "Toujours introuvable ? Voir Réglages avancés.";

/** Reconnexion qui échoue de façon répétée : on renvoie vers les réglages avancés (quelle que soit la raison). */
export function suggestsAdvancedSettings(state: BridgeState): boolean {
  return state.status === "disconnected" && state.attempt >= REPEATED_FAILURE_ATTEMPTS;
}

/**
 * Connexion perdue, reconnexion automatique. Le domaine ne rend « rejected » que pour un refus
 * fatal : un délai dépassé ou une demande incomprise donnent « disconnected » avec la raison, et
 * l'assistant a alors répondu (il n'est pas « introuvable »).
 */
function disconnectedText(state: BridgeState): string {
  const hint = suggestsAdvancedSettings(state) ? ` ${ADVANCED_SETTINGS_HINT}` : "";
  switch (state.rejection) {
    case "handshake_timeout":
      return `L'assistant n'a pas reçu le code à temps : nouvelle tentative automatique…${hint}`;
    case "invalid_message":
      return `L'assistant n'a pas compris la demande : nouvelle tentative automatique…${hint}`;
    default:
      return `Ordinateur introuvable : lancez l'assistant (étape 1). Nouvelle tentative automatique…${hint}`;
  }
}

/** Refus fatal (« rejected ») : code refusé, versions différentes, ou refus sans raison connue. */
function rejectionText(state: BridgeState): string {
  switch (state.rejection) {
    case "invalid_token":
      return "Code refusé : recopiez le code affiché par l'assistant.";
    case "invalid_code":
      return "Code refusé : recopiez le dernier code affiché par l'assistant.";
    case "pairing_interrupted":
      return "Liaison perdue pendant l'appairage : recopiez le dernier code affiché par l'assistant.";
    case "too_many_attempts":
      return "Trop d'essais : attendez le nouveau code affiché par l'assistant, puis recopiez-le.";
    case "protocol_mismatch":
      // Le site est trop ancien (onglet resté ouvert) ; sans côté connu, on propose les deux.
      return state.outdated === "app"
        ? "Cette page n'est plus à jour : rechargez-la."
        : "Une mise à jour est nécessaire : rechargez la page, puis mettez à jour l'assistant si le problème persiste.";
    default:
      return "Connexion refusée par l'assistant : relancez-le (étape 1), puis réessayez.";
  }
}

export type StepStatus = "done" | "current" | "upcoming";

export const STEP_LABEL: Record<StepStatus, string> = {
  done: "Étape faite",
  current: "Étape en cours",
  upcoming: "Étape à venir",
};

/**
 * Pastilles des trois étapes, calculées depuis l'état de connexion. Connexion à la première
 * tentative : le code a été donné, l'étape 2 est en cours ; sinon l'assistant n'est pas joint
 * (étape 1). Un refus de code prouve que l'assistant répond (étape 1 faite), pas un refus de
 * version (il faut le mettre à jour). Limite du domaine : `connecting` avec `attempt` 0 marque
 * l'étape 1 faite dès l'ouverture, avant même de savoir si l'assistant répond. Relié : les trois
 * étapes sont faites.
 */
export function guideSteps(state: BridgeState): [StepStatus, StepStatus, StepStatus] {
  switch (state.status) {
    case "connected":
      return ["done", "done", "done"];
    case "connecting":
      return state.attempt === 0
        ? ["done", "current", "upcoming"]
        : ["current", "upcoming", "upcoming"];
    case "rejected":
      return state.rejection === "protocol_mismatch"
        ? ["current", "upcoming", "upcoming"]
        : ["done", "current", "upcoming"];
    case "update_required":
    case "idle":
    case "disconnected":
      return ["current", "upcoming", "upcoming"];
  }
}

export const STOP_TRYING_LABEL = "Arrêter d'essayer";
export const OPEN_ADVANCED_SETTINGS_LABEL = "Ouvrir les réglages avancés";

/**
 * Action du pied : « disconnect » dès qu'une connexion existe (en cours, perdue avec reconnexion
 * automatique, ou reliée) : c'est le seul moyen d'arrêter la boucle de tentatives. Un refus n'a pas
 * de boucle : « Relier » pour réessayer.
 */
export function guideFooterAction(state: BridgeState): keyof typeof GUIDE_FOOTER_ACTIONS {
  // Refus définitif (ou assistant à mettre à jour, connexion fermée) : « Relier » pour réessayer.
  const settled =
    state.status === "idle" ||
    state.status === "rejected" ||
    (state.status === "update_required" && !state.maintenance);
  return settled ? "connect" : "disconnect";
}

/** Libellé du bouton d'arrêt : « Arrêter d'essayer » pendant les tentatives, « Déconnecter » une fois relié. */
export function guideFooterLabel(state: BridgeState): string {
  const action = guideFooterAction(state);
  if (action === "connect") return GUIDE_FOOTER_ACTIONS.connect;
  return state.status === "connected" ? GUIDE_FOOTER_ACTIONS.disconnect : STOP_TRYING_LABEL;
}

/** « Relier » est possible avec un code court, ou un long code non vide et de taille raisonnable. */
export function canRelier(code: string): boolean {
  return parsePairingInput(code) !== null;
}

/** Au-delà de cette longueur, la saisie ne peut plus être un code court (`K7M - 4QX` en fait 9). */
const MAX_SHORT_CODE_INPUT = 12;

/** Caractères d'un code en cours de frappe : alphabet du code et confusions de lecture (O, I, L). */
const CODE_TYPING_PATTERN = /^[0-9A-HJKMNP-TV-ZOIL]*$/;

/**
 * La saisie peut être (le début d') un code court, pas un long code : l'affichage « Afficher »
 * n'a alors rien à révéler. Court, et sans caractère hors alphabet une fois tirets et espaces
 * retirés.
 */
export function isShortCodeInput(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.length > MAX_SHORT_CODE_INPUT) return false;
  const compact = trimmed.toUpperCase().replace(/[\s-]/g, "");
  return compact.length <= PAIRING_CODE_LENGTH && CODE_TYPING_PATTERN.test(compact);
}

/**
 * Le champ masque-t-il la saisie ? Un code court se recopie : il reste lisible. Un long code (secret
 * durable) est masqué, sauf demande (« Afficher »), et toujours une fois relié.
 */
export function codeFieldMasked(
  value: string,
  shown: boolean,
  context: { connected?: boolean } = {},
): boolean {
  if (context.connected) return true;
  if (shown) return false;
  return !isShortCodeInput(value);
}

export function tokenTooLongMessage(): string {
  return "Ce code est trop long : collez uniquement le code affiché par l'assistant.";
}

export const COPY_MESSAGES = {
  copied: "Copié",
  manual: "Sélectionné : copiez avec Ctrl/Cmd+C",
} as const;

export type CopyOutcome = keyof typeof COPY_MESSAGES;

/** Copie via l'écriture fournie (Clipboard API) ; `manual` quand elle manque ou échoue (repli : sélection). */
export async function copyToClipboard(
  text: string,
  write: ((text: string) => Promise<void>) | undefined,
): Promise<CopyOutcome> {
  if (!write) return "manual";
  try {
    await write(text);
    return "copied";
  } catch {
    return "manual";
  }
}

/** Indice Safari : ws:// depuis une page https est souvent bloqué ; utile après un échec. */
export function shouldShowSafariHint(
  state: BridgeState,
  isSafari: boolean,
  protocol: string | null,
): boolean {
  const failing = state.status === "disconnected" || state.status === "connecting";
  return isSafari && protocol === "https:" && state.attempt > 0 && failing;
}
