import type { ClaudeLoginAccess } from "./claude-login-access";

export const CLAUDE_LOGIN_ACTION = "Se connecter à Claude";
const RESEND_HINT = "« Renvoyer » s'active dès que Claude est connecté.";
const MANUAL_HELP =
  "Lancez « claude » puis « /login » dans un terminal, ou « Se reconnecter à Claude… » dans l'app de bureau.";

const MANUAL_COMMAND = "claude /login";
const FAILURES = {
  binary_not_found: {
    text: "Impossible d'ouvrir la connexion : le programme Claude est introuvable sur cet ordinateur. Réinstallez Open Space, puis réessayez.",
    command: null,
  },
  no_terminal: {
    text: "Aucune fenêtre de terminal n'a pu s'ouvrir. Ouvrez un terminal sur cet ordinateur et lancez :",
    command: MANUAL_COMMAND,
  },
} as const;

export interface ClaudeLoginInvitationView {
  /** Le bouton « Se connecter à Claude » ; `null` : rien à proposer (connecté, bridge ancien). */
  readonly login: { readonly label: string; readonly disabled: boolean } | null;
  /** « Renvoyer le message » / « Relancer » reste désactivé tant que Claude n'est pas connecté. */
  readonly resendDisabled: boolean;
  readonly hint: string | null;
  /** Bridge ancien : l'instruction texte à la place du bouton. */
  readonly manualHelp: string | null;
  /** Le lancement a échoué : le message (et la commande à la main), avec « Réessayer ». */
  readonly failure: { readonly text: string; readonly command: string | null } | null;
  /** Il y a quelque chose à montrer : sinon, aucun encart (pas de conteneur vide). */
  readonly visible: boolean;
}

const NOTHING: ClaudeLoginInvitationView = {
  login: null,
  resendDisabled: false,
  hint: null,
  manualHelp: null,
  failure: null,
  visible: false,
};

/**
 * L'invitation affichée quand un échec vient de l'absence de connexion à Claude (#216), partagée par
 * le chat du CEO, la décision du CEO et la tâche échouée. Sans lien branché (`null`), rien ne bloque.
 */
export function claudeLoginInvitation(access: ClaudeLoginAccess | null): ClaudeLoginInvitationView {
  if (access === null || access.connected) return NOTHING;
  const failure =
    access.canStart && !access.busy && access.failure ? FAILURES[access.failure] : null;
  return {
    login: access.canStart
      ? access.busy
        ? { label: "Connexion à Claude…", disabled: true }
        : { label: failure ? "Réessayer" : CLAUDE_LOGIN_ACTION, disabled: false }
      : null,
    resendDisabled: true,
    hint: RESEND_HINT,
    manualHelp: access.canStart ? null : MANUAL_HELP,
    failure,
    visible: true,
  };
}
