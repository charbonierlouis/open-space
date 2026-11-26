import type { Id } from "@open-space/shared/domain";
import type { Capability, RecruitmentProfile } from "../domain/recruitment-catalogue";
import type { Office } from "../domain/office";
import type { Roster } from "../domain/roster";
import { freeSeats } from "../domain/staffing";

/** Pastille d'un poste : occupé à la couleur de son agent, libre en creux. */
export type SeatDot =
  { readonly kind: "taken"; readonly color: string } | { readonly kind: "free" };

/** Un bureau proposé à l'embauche (carte radio). */
export interface SeatChoice {
  readonly id: Id;
  readonly name: string;
  readonly project: string;
  readonly seats: readonly SeatDot[];
  readonly freeSeats: number;
  /** Plus de poste libre : carte grisée et désactivée. */
  readonly full: boolean;
  readonly freeLabel: string;
}

/** Bureaux, pastilles de postes et postes libres (places − agents), dans l'ordre des bureaux. */
export function seatChoices(offices: readonly Office[], roster: Roster): SeatChoice[] {
  return offices.map((office) => {
    const agents = roster[office.id] ?? [];
    const free = freeSeats(office, agents.length);
    const taken: SeatDot[] = agents
      .slice(0, office.seats)
      .map((agent) => ({ kind: "taken", color: agent.appearance.color }));
    const dots: SeatDot[] = [
      ...taken,
      ...Array.from({ length: free }, () => ({ kind: "free" }) as const),
    ];
    return {
      id: office.id,
      name: office.name,
      project: office.workingDirectory,
      seats: dots,
      freeSeats: free,
      full: free === 0,
      freeLabel:
        free === 0 ? "Complet" : `${free} poste${free > 1 ? "s" : ""} libre${free > 1 ? "s" : ""}`,
    };
  });
}

/** Bureau présélectionné : le bureau ciblé s'il a de la place, sinon le premier qui en a. */
export function preselectedOffice(
  choices: readonly SeatChoice[],
  focusedOfficeId: Id | null,
): Id | null {
  const open = choices.filter((choice) => !choice.full);
  return (open.find((choice) => choice.id === focusedOfficeId) ?? open[0])?.id ?? null;
}

/** Le choix de l'utilisateur tant que son bureau a de la place ; sinon la présélection. */
export function selectedOffice(
  choices: readonly SeatChoice[],
  picked: Id | null,
  focusedOfficeId: Id | null,
): Id | null {
  return (
    choices.find((choice) => choice.id === picked && !choice.full)?.id ??
    preselectedOffice(choices, focusedOfficeId)
  );
}

export function hireStepTitle(name: string): string {
  return `Où va travailler ${name} ?`;
}

export function installsLine(pronoun: RecruitmentProfile["pronoun"]): string {
  return `${pronoun === "elle" ? "Elle" : "Il"} s'installera au premier poste libre du bureau choisi.`;
}

export function hireButtonLabel(name: string, officeName: string | null, pending: boolean): string {
  if (pending) return "Embauche en cours…";
  return officeName === null ? `Embaucher ${name}` : `Embaucher ${name} au ${officeName}`;
}

/**
 * Rappel « rien ne se fait sans votre accord », adapté à ce que le profil prévoit : un profil en
 * lecture seule ne promet pas de modifier quoi que ce soit.
 */
export function permissionReminder(name: string, capabilities: readonly Capability[]): string {
  const actions = [
    capabilities.some((capability) => capability.kind === "edit") ? "modifier un fichier" : null,
    capabilities.some((capability) => capability.kind === "commands")
      ? "lancer une commande"
      : null,
  ].filter((action) => action !== null);
  if (actions.length === 0) {
    return `${name} lit votre projet sans rien modifier. Toute autre action demande d'abord votre accord : rien ne se fait sans votre accord.`;
  }
  return `${name} lèvera la main avant de ${actions.join(" ou de ")} : rien ne se fait sans votre accord.`;
}
