import type { Id } from "@open-space/shared/domain";
import type { HireFromCatalogueFailure } from "../application/hire-from-catalogue";
import type { OrganisationStatus } from "../application/organisation-session";
import type { Agent } from "../domain/agent";
import type { Office } from "../domain/office";
import { profileTools, type RecruitmentProfile } from "../domain/recruitment-catalogue";
import { err, type Result } from "../domain/result";
import type { Roster } from "../domain/roster";
import { freeSeats } from "../domain/staffing";
import { UNAVAILABLE_TITLE } from "./organisation-view";

/** Carte de CV : ce que l'Agence affiche d'un profil. */
export interface ProfileCard {
  readonly id: string;
  readonly name: string;
  readonly role: string;
  readonly description: string;
  /**
   * Outils, ceux exécutés sans demande d'abord ; `onApproval` : usage prévu sur approbation (ce
   * n'est pas un plafond : tout autre outil demande aussi l'approbation).
   */
  readonly tools: readonly { readonly name: string; readonly onApproval: boolean }[];
  /** Mise en garde sur `Bash` pour les profils qui le prévoient, sinon `null`. */
  readonly bashNote: string | null;
  readonly model: string;
  readonly color: string;
}

export const DEFAULT_MODEL_LABEL = "Modèle par défaut";

/**
 * Légende des outils. Le bridge n'a pas de liste blanche : les pointillés disent ce que l'agent
 * est censé utiliser, pas ce qu'il lui est interdit de demander.
 */
export const APPROVAL_LEGEND =
  "Trait plein : outils exécutés sans demande. Tout autre outil (dont ceux en pointillés) ne s'exécute qu'avec votre approbation, à chaque usage.";

/** Une commande approuvée n'est pas confinée : elle a les droits de l'utilisateur (bac à sable : #33). */
export const BASH_NOTE =
  "Bash : une commande que vous approuvez s'exécute avec vos droits d'utilisateur (bac à sable prévu : #33).";

export function profileCard(profile: RecruitmentProfile): ProfileCard {
  const { draft } = profile;
  return {
    id: profile.id,
    name: draft.name,
    role: draft.role,
    description: profile.description,
    tools: profileTools(profile).map((name) => ({
      name,
      onApproval: !draft.allowedTools.includes(name),
    })),
    bashNote: profile.expectedApprovalTools.includes("Bash") ? BASH_NOTE : null,
    model: draft.model === "" ? DEFAULT_MODEL_LABEL : draft.model,
    color: draft.appearance.color,
  };
}

/** Un bureau proposé pour le recrutement. */
export interface OfficeChoice {
  readonly id: Id;
  readonly name: string;
  readonly freeSeats: number;
  /** Plus de poste libre : choix désactivé. */
  readonly full: boolean;
  readonly label: string;
}

/** Bureaux et postes libres (places − agents du bureau), dans l'ordre des bureaux. */
export function officeChoices(offices: readonly Office[], roster: Roster): OfficeChoice[] {
  return offices.map((office) => {
    const free = freeSeats(office, roster[office.id]?.length ?? 0);
    return {
      id: office.id,
      name: office.name,
      freeSeats: free,
      full: free === 0,
      label: `${office.name} · ${free === 0 ? "complet" : `${free} poste${free > 1 ? "s" : ""} libre${free > 1 ? "s" : ""}`}`,
    };
  });
}

/** Bureau présélectionné : le bureau ciblé s'il a de la place, sinon le premier qui en a. */
export function defaultOfficeChoice(
  choices: readonly OfficeChoice[],
  focusedOfficeId: Id | null,
): Id | null {
  const open = choices.filter((choice) => !choice.full);
  return (open.find((choice) => choice.id === focusedOfficeId) ?? open[0])?.id ?? null;
}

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
      return failure.message;
    case "not_ready":
      return `${UNAVAILABLE_TITLE} : réessayez quand la liste est chargée.`;
    case "unknown_profile":
      return "Ce profil n'existe plus dans le catalogue.";
    case "unavailable":
      return `${UNAVAILABLE_TITLE} : l'agent n'a pas pu être recruté, ou le serveur n'a pas répondu à temps (il a peut-être été recruté : la liste a été relue).`;
  }
}

export function hireSuccessMessage(agentName: string, officeName: string): string {
  return `${agentName} a rejoint le bureau « ${officeName} ».`;
}

/** L'Agence est utilisable seulement quand les bureaux sont chargés. */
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
        message: `Agence de recrutement indisponible : base de données arrêtée ou API désactivée. Utilisez « Réessayer » ci-dessus.`,
      };
  }
}

/**
 * Un seul recrutement à la fois : pendant l'attente, les « Recruter » des autres profils sont
 * désactivés (le résultat ne peut pas atterrir dans la carte d'un autre profil).
 */
export function isRecruitDisabled(pendingProfileId: string | null, profileId: string): boolean {
  return pendingProfileId !== null && pendingProfileId !== profileId;
}

/** Échec d'un recrutement, rattaché au profil soumis. */
export interface HireError {
  readonly profileId: string;
  readonly message: string;
}

/**
 * Où annoncer l'échec : dans le formulaire du profil soumis s'il est visible ; sinon (Agence
 * fermée, autre carte ouverte) dans la zone du panneau, toujours présente.
 */
export function hireErrorPlacement(
  error: HireError | null,
  view: { readonly shown: boolean; readonly choosing: string | null },
): "none" | "form" | "panel" {
  if (error === null) return "none";
  return view.shown && view.choosing === error.profileId ? "form" : "panel";
}

/** Message de la zone du panneau : il nomme le profil, la carte n'étant pas forcément visible. */
export function panelHireError(profileName: string, message: string): string {
  return `Recrutement de ${profileName} : ${message}`;
}
