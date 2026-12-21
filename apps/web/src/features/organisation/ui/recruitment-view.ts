import type { HireFromCatalogueFailure } from "../application/hire-from-catalogue";
import type { OrganisationStatus } from "../application/organisation-session";
import type { Agent } from "../domain/agent";
import { err, type Result } from "../domain/result";
import { UNAVAILABLE_TITLE } from "./organisation-view";

/**
 * Lance un recrutement sans jamais laisser l'appelant bloqué : une promesse rejetée (adapter hors
 * contrat) devient un échec « indisponible ».
 */
export async function attemptHire(
  hire: () => Promise<Result<Agent, HireFromCatalogueFailure>>,
): Promise<Result<Agent, HireFromCatalogueFailure>> {
  try {
    return await hire();
  } catch {
    return err({ kind: "unavailable" });
  }
}

/** Message affiché après un recrutement refusé ou impossible. */
export function describeHireFailure(failure: HireFromCatalogueFailure): string {
  switch (failure.kind) {
    case "rejected":
      return failure.code === "profile_already_hired"
        ? "Ce profil est déjà embauché dans votre entreprise (peut-être depuis un autre onglet) : la liste est à jour, retournez à la boutique."
        : failure.message;
    case "not_ready":
      return `${UNAVAILABLE_TITLE} : réessayez quand la liste est chargée.`;
    case "unknown_profile":
      return "Ce profil n'existe plus dans le catalogue.";
    case "unavailable":
      return `${UNAVAILABLE_TITLE} : l'agent n'a pas pu être recruté, ou le serveur n'a pas répondu à temps (il a peut-être été recruté : la liste a été relue).`;
  }
}

/** La boutique est utilisable seulement quand les bureaux sont chargés. */
export function agencyAvailability(status: OrganisationStatus): {
  enabled: boolean;
  message: string | null;
} {
  switch (status) {
    case "ready":
      return { enabled: true, message: null };
    case "loading":
      return { enabled: false, message: "Chargement des bureaux…" };
    case "unavailable":
      return {
        enabled: false,
        message: `Boutique indisponible : base de données arrêtée ou API désactivée.`,
      };
  }
}

/**
 * Ce que montre la boutique : le message d'indisponibilité, ou son contenu. L'étape d'embauche reste
 * montée pendant l'embauche et tant qu'elle porte une erreur (une base qui tombe pendant l'embauche
 * ne doit pas faire perdre le message d'échec).
 */
export function shopScreen(
  availability: { enabled: boolean },
  state: { hiring: boolean; hireError: boolean },
): "content" | "unavailable" {
  return availability.enabled || state.hiring || state.hireError ? "content" : "unavailable";
}

/** Durée d'affichage de la bulle « a rejoint l'équipe ». */
export const JOINED_TOAST_MS = 5000;

/** Bulle après l'embauche : le nom final vient du serveur (« Rose (2) »). */
export function joinedTeamMessage(agentName: string): string {
  return `${agentName} a rejoint l'équipe`;
}
