import type { Id } from "@open-space/shared/domain";
import type { Capability, RecruitmentProfile } from "../domain/recruitment-catalogue";
import { ensureOfficeAcceptsHires } from "../domain/ceo";
import { hasProject, type Office } from "../domain/office";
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
  /** « Projet : x », ou « Aucun projet pour l'instant » (#138). */
  readonly projectLine: string;
  readonly seats: readonly SeatDot[];
  /** Plus de poste libre : carte grisée et désactivée. */
  readonly full: boolean;
  readonly freeLabel: string;
}

const isHirable = (office: Office): boolean => ensureOfficeAcceptsHires(office).ok;

/** Bureaux, pastilles de postes et postes libres (places − agents), dans l'ordre des bureaux. */
export function seatChoices(offices: readonly Office[], roster: Roster): SeatChoice[] {
  // Le bureau du CEO n'accueille aucune embauche : il n'est jamais proposé.
  return offices.filter(isHirable).map((office) => {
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
      projectLine: hasProject(office)
        ? `Projet : ${office.workingDirectory}`
        : "Aucun projet pour l'instant",
      seats: dots,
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

/**
 * Le choix retenu : le clic de l'utilisateur, sinon le bureau présélectionné à l'ouverture de l'étape.
 * Mémorisé, il compte comme un choix explicite : s'il se remplit, `selectedOffice` ne bascule pas
 * silencieusement vers un autre bureau.
 */
export function explicitChoice(picked: Id | null, initial: Id | null): Id | null {
  return picked ?? initial;
}

/** Échap dans l'étape : retour au catalogue (la fenêtre reste ouverte), ignoré pendant l'embauche. */
export function hireStepEscape(state: { pending: boolean }): "back" | "ignore" {
  return state.pending ? "ignore" : "back";
}

/** Le choix de l'utilisateur tant que son bureau a de la place ; sinon la présélection. */
export function selectedOffice(
  choices: readonly SeatChoice[],
  picked: Id | null,
  focusedOfficeId: Id | null,
): Id | null {
  const pickedChoice = choices.find((choice) => choice.id === picked);
  // Le bureau choisi est devenu complet : pas de bascule silencieuse, l'utilisateur en choisit un autre
  // (`seatNotice` le lui dit).
  if (pickedChoice) return pickedChoice.full ? null : pickedChoice.id;
  return preselectedOffice(choices, focusedOfficeId);
}

/** Pourquoi aucun bureau n'est choisi (bureau devenu complet, ou plus aucun poste libre) ; sinon `null`. */
export function seatNotice(
  choices: readonly SeatChoice[],
  picked: Id | null,
  name: string,
): string | null {
  const pickedChoice = choices.find((choice) => choice.id === picked);
  if (pickedChoice?.full) {
    return `« ${pickedChoice.name} » vient d'être complet : choisissez un autre bureau.`;
  }
  if (choices.every((choice) => choice.full)) {
    return `Aucun bureau n'a de poste libre : ouvrez un nouveau bureau pour accueillir ${name}.`;
  }
  return null;
}

export function hireStepTitle(name: string): string {
  return `Où va travailler ${name} ?`;
}

export function installsLine(pronoun: RecruitmentProfile["pronoun"]): string {
  const who = pronoun === "neutre" ? "Il ou elle" : pronoun === "elle" ? "Elle" : "Il";
  return `${who} s'installera au premier poste libre du bureau choisi.`;
}

export function hireButtonLabel(name: string, officeName: string | null, pending: boolean): string {
  if (pending) return "Embauche en cours…";
  return officeName === null ? `Embaucher ${name}` : `Embaucher ${name} dans « ${officeName} »`;
}

/** Version courte pour le bouton collant des petits écrans (le nom accessible suit le texte visible). */
export function hireButtonShortLabel(
  name: string,
  officeName: string | null,
  pending: boolean,
): string {
  if (pending) return "Embauche en cours…";
  return officeName === null ? `Embaucher ${name}` : `Embaucher ${name} · ${officeName}`;
}

/**
 * Rappel adapté à ce que le profil prévoit : un profil en lecture seule ne promet pas de modifier
 * quoi que ce soit, et seul ce qui demande vraiment l'accord annonce « lèvera la main ». La lecture
 * seule est une vraie restriction (#69) : tout autre outil est refusé d'office.
 */
export function permissionReminder(name: string, capabilities: readonly Capability[]): string {
  const asking = capabilities.filter(
    (capability) => capability.kind !== "read" && capability.asksFirst,
  );
  const actions = asking.map((capability) => {
    switch (capability.kind) {
      case "edit":
        return "de modifier un fichier";
      case "commands":
        return "de lancer une commande";
      case "web":
        return "de consulter un site web";
      default:
        return "d'effectuer une autre action";
    }
  });
  if (actions.length === 0 && capabilities.some((capability) => capability.kind !== "read")) {
    return `${name} utilise ses outils autorisés sans demander votre accord.`;
  }
  if (actions.length === 0) {
    return `${name} ne peut que lire : tout le reste lui est interdit, sans même vous le demander.`;
  }
  return `${name} lèvera la main avant ${actions.join(" ou ")} : vous gardez la main sur ces actions.`;
}
