import type { LinkOutcome } from "../application/pair-with-link";

/** Étape de la page : en cours, ou l'issue de la liaison. */
export type LinkComputerStage = "pending" | Exclude<LinkOutcome, "no_invitation">;

export type LinkTone = "pending" | "ok" | "problem";

/** `enter-code` : saisir un code dans l'application ; `go-home` : aller à Open Space. */
export type LinkAction = "none" | "enter-code" | "go-home";

/**
 * Entrée dans l'application depuis `/relier` : par la connexion, car `/` montre la landing page à
 * un visiteur sans session (#77). Clerk renvoie tout de suite vers `/` si une session existe déjà.
 */
export const APP_ENTRY_HREF = "/connexion?redirect_url=%2F";

export interface LinkComputerView {
  title: string;
  message: string;
  hint: string;
  tone: LinkTone;
  action: LinkAction;
  actionLabel: string;
  /** Cible de l'action (toujours `APP_ENTRY_HREF`) ; vide sans action. */
  actionHref: string;
}

const TITLE = "Relier mon ordinateur";
const RETRY_HINT =
  "Réessayez depuis l'application : cliquez sur « Ouvrir Open Space » dans la barre de menus.";

const view = (
  tone: LinkTone,
  message: string,
  extra: Partial<Pick<LinkComputerView, "hint" | "action" | "actionLabel">> = {},
): LinkComputerView => ({
  title: TITLE,
  message,
  hint: "",
  action: "none",
  actionLabel: "",
  actionHref: "",
  tone,
  ...extra,
  ...(extra.action && extra.action !== "none" ? { actionHref: APP_ENTRY_HREF } : {}),
});

const ENTER_CODE = { action: "enter-code", actionLabel: "Saisir un code" } as const;

/** Libellés simples de la page : ni « token », ni « bridge », ni « port », ni « appairage ». */
const VIEWS: Record<LinkComputerStage, LinkComputerView> = {
  pending: view("pending", "Liaison de votre ordinateur en cours…"),
  paired: view("ok", "Ordinateur relié. Ouverture d'Open Space…"),
  expired_or_used: view("problem", "Ce lien a expiré ou a déjà servi.", {
    hint: RETRY_HINT,
    ...ENTER_CODE,
  }),
  too_many_attempts: view(
    "problem",
    "Trop d'essais : patientez puis réessayez depuis l'application.",
    { hint: RETRY_HINT, ...ENTER_CODE },
  ),
  bridge_unreachable: view(
    "problem",
    "Open Space ne tourne pas sur cet ordinateur. Lancez l'application, puis « Ouvrir Open Space ».",
  ),
  protocol_mismatch: view(
    "problem",
    "Une mise à jour de l'assistant est nécessaire : mettez à jour l'application Open Space.",
  ),
  app_outdated: view("problem", "Cette page n'est plus à jour : rechargez-la, puis réessayez."),
  interrupted: view(
    "problem",
    "Liaison perdue pendant la connexion : réessayez depuis l'application.",
  ),
  incomplete: view("problem", "Lien incomplet.", {
    action: "go-home",
    actionLabel: "Aller à Open Space",
  }),
};

export function linkComputerView(stage: LinkComputerStage): LinkComputerView {
  return VIEWS[stage];
}
