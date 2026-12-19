import type { ClaudeLoginState } from "../application/start-claude-login";
import type { ClaudeSignIn } from "../domain/claude-sign-in";

/** Libellé du bouton qui ouvre la connexion de Claude sur l'ordinateur (#216). */
export const CLAUDE_LOGIN_LABEL = "Se connecter à Claude";

const SIGNED_OUT_TITLE = "Claude n'est pas connecté sur cet ordinateur";
/** Commande à lancer à la main quand aucun terminal ne s'est ouvert : du code, pas un libellé. */
const MANUAL_COMMAND = "claude /login";

/** Ce que la vue sait de la connexion de Claude et du bridge. */
export interface ClaudeLoginContext {
  /** L'ordinateur est relié. */
  readonly linked: boolean;
  readonly signIn: ClaudeSignIn;
  readonly login: ClaudeLoginState;
  /** Le bridge négocie une version qui sait ouvrir la connexion (≥ v25). */
  readonly supported: boolean;
}

export type ClaudeLoginPanelView =
  | {
      readonly kind: "offer";
      readonly title: string;
      readonly body: string;
      readonly action: string;
      readonly reassurance: string;
    }
  | { readonly kind: "starting"; readonly title: string }
  | {
      readonly kind: "waiting";
      readonly title: string;
      readonly body: string;
      readonly hint: string;
      readonly footnote: string;
    }
  | {
      readonly kind: "failed";
      readonly tone: "error" | "warning";
      readonly title: string;
      readonly body: string;
      /** Commande à lancer à la main ; `null` quand il n'y en a pas. */
      readonly command: string | null;
      readonly retry: string;
    }
  | {
      readonly kind: "manual";
      readonly title: string;
      readonly body: string;
      readonly note: string;
    };

/**
 * L'encart « Claude n'est pas connecté » de la fenêtre de connexion (#216), ou `null` quand il n'y a
 * rien à dire. Jamais d'erreur brute ni de chemin : chaque échec dit quoi faire ensuite.
 */
export function claudeLoginPanel(context: ClaudeLoginContext): ClaudeLoginPanelView | null {
  if (!context.linked) return null;
  const { login } = context;
  switch (login.phase) {
    case "starting":
      return { kind: "starting", title: "Ouverture de la connexion à Claude…" };
    case "waiting":
      return {
        kind: "waiting",
        title: "Terminez la connexion sur votre ordinateur",
        body: "Une fenêtre de terminal vient de s'ouvrir. Suivez ses instructions : votre navigateur affichera la page de connexion de Claude.",
        hint: "On vérifie toutes les 10 secondes…",
        footnote:
          "Au bout de 5 minutes sans connexion, la vérification s'arrête et le bouton « Se connecter à Claude » revient.",
      };
    case "failed":
      return login.reason === "binary_not_found"
        ? {
            kind: "failed",
            tone: "error",
            title: "Impossible d'ouvrir la connexion à Claude",
            body: "Le programme Claude est introuvable sur cet ordinateur. Réinstallez Open Space (ou les dépendances du projet), puis réessayez.",
            command: null,
            retry: "Réessayer",
          }
        : {
            kind: "failed",
            tone: "warning",
            title: "Connectez Claude à la main",
            body: "Aucune fenêtre de terminal n'a pu s'ouvrir. Ouvrez un terminal sur cet ordinateur et lancez :",
            command: MANUAL_COMMAND,
            retry: "Réessayer",
          };
    case "connected":
      return null;
    case "idle":
      if (context.signIn !== "signed_out") return null;
      return context.supported
        ? {
            kind: "offer",
            title: SIGNED_OUT_TITLE,
            body: "Les agents ne peuvent pas travailler tant que Claude n'est pas connecté. Une fenêtre de connexion va s'ouvrir sur votre ordinateur.",
            action: CLAUDE_LOGIN_LABEL,
            reassurance:
              "Votre mot de passe est saisi uniquement sur la page officielle de Claude, jamais dans Open Space.",
          }
        : {
            kind: "manual",
            title: SIGNED_OUT_TITLE,
            body: "Lancez « claude » puis « /login » dans un terminal, ou « Se reconnecter à Claude… » dans l'app de bureau.",
            note: "Pas de bouton : la version de l'ordinateur ne sait pas encore ouvrir la connexion. Mettre à jour Open Space l'ajoute.",
          };
  }
}

/** Le bouton à côté de la pastille : seulement quand Claude est déconnecté et que le bridge sait l'ouvrir. */
export function claudeLoginButton(context: ClaudeLoginContext): { label: string } | null {
  const { login } = context;
  const idle = login.phase === "idle" || login.phase === "failed";
  return context.linked && context.supported && context.signIn === "signed_out" && idle
    ? { label: CLAUDE_LOGIN_LABEL }
    : null;
}

/** La notification « Claude est connecté », une fois la connexion détectée. */
export function claudeConnectedToast(
  login: ClaudeLoginState,
): { title: string; detail: string } | null {
  return login.phase === "connected"
    ? { title: "Claude est connecté", detail: "Vos agents peuvent reprendre le travail." }
    : null;
}
