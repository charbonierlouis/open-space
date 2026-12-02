import type { Welcome } from "../application/load-company";

/** Dit aussi, dans le menu du compte, ce que les comptes ne changent pas. */
export const DEVICE_PAIRING_NOTE =
  "Le lien avec votre ordinateur reste propre à chaque navigateur et à chaque appareil : il faudra le refaire sur un autre appareil.";

export interface WelcomeView {
  readonly title: string;
  readonly subtitle: string;
  readonly nameLabel: string;
  /** Encadré vert : des données d'avant les comptes ont été rattachées (sans chiffres : non connus à ce stade). */
  readonly legacyNotice: string | null;
  readonly deviceNote: string;
  readonly confirmLabel: string;
}

export function welcomeView(welcome: Welcome): WelcomeView {
  return {
    title: "Votre entreprise est prête",
    subtitle: "Donnez-lui un nom, vous pourrez le changer plus tard.",
    nameLabel: "Nom de votre entreprise",
    legacyNotice:
      welcome === "claimed_legacy"
        ? "Nous avons retrouvé une entreprise créée avant les comptes. Elle est maintenant rattachée à votre compte : vos bureaux, agents et tâches sont toujours là."
        : null,
    deviceNote: DEVICE_PAIRING_NOTE,
    confirmLabel: "C'est parti",
  };
}

/** Renommer seulement si le nom a changé ; un nom vidé part à l'API pour être refusé avec son message. */
export function needsRename(current: string, draft: string): boolean {
  return draft.trim() !== current.trim();
}
