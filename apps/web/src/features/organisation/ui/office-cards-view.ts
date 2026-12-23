import type { Id } from "@open-space/shared/domain";
import type { Agent } from "../domain/agent";
import type { Ambiance } from "../domain/ambiance";
import { hasProject, type Office } from "../domain/office";
import type { Roster } from "../domain/roster";
import { ensureOfficeNotCeo, isCeoOffice } from "../domain/ceo";
import type { OfficeKind } from "../domain/office";
import { ensureOfficeCanClose } from "../domain/staffing";
import { officeBadge } from "./ceo-office-badge";

/** Avatar d'un agent dans la pile de la carte : initiale sur fond pastel de sa couleur. */
export interface AvatarView {
  readonly id: Id;
  readonly name: string;
  readonly initial: string;
  readonly background: string;
}

/** Ce que la carte d'un bureau affiche (« Mes bureaux »). Aucune activité : l'app ne la connaît pas encore. */
export interface OfficeCardView {
  readonly id: Id;
  readonly kind: OfficeKind;
  readonly name: string;
  /** Le projet : le dossier du dépôt, relatif à la racine des espaces de travail (vide : bureau du CEO). */
  readonly project: string;
  /** Ligne de projet de la carte : le projet, le libellé du CEO, ou rien (bureau standard sans projet : « Aucun projet pour l'instant » est déjà affiché par `needsProject`). */
  readonly projectLine: string | null;
  readonly ambiance: Ambiance;
  readonly seats: number;
  /** « 2 / 4 postes » ; `null` pour le bureau du CEO (un seul poste, le sien : le badge suffit). */
  readonly seatsLabel: string | null;
  readonly avatars: readonly AvatarView[];
  /** Renommer, changer d'ambiance, fermer : jamais pour le bureau du CEO (non personnalisable). */
  readonly editable: boolean;
  /** Badge du bureau du CEO (« Bureau du CEO · ne se modifie pas ») à la place des actions ; `null` sinon. */
  readonly badge: string | null;
  /** Bureau standard sans projet (#138) : la carte propose « Choisir un projet » (jamais pour le CEO). */
  readonly needsProject: boolean;
  /** Fermer est possible côté navigateur : aucun agent (les tâches ne sont connues que du serveur). */
  readonly canClose: boolean;
  /** Consignes du bureau (#445). */
  readonly guidelineCount: number;
}

/** « 2 / 4 postes ». */
export function seatsLabel(agents: number, seats: number): string {
  return `${agents} / ${seats} postes`;
}

/** Fond pastel d'une couleur `#rrggbb` : 85 % de blanc. */
export function avatarBackground(color: string): string {
  const channels = [1, 3, 5].map((start) => Number.parseInt(color.slice(start, start + 2), 16));
  return `#${channels
    .map((channel) =>
      Math.round(channel * 0.15 + 255 * 0.85)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

export function toAvatar(agent: Agent): AvatarView {
  const color = agent.appearance.color;
  return {
    id: agent.id,
    name: agent.name,
    initial: agent.name.trim().charAt(0).toLocaleUpperCase("fr") || "?",
    background: avatarBackground(color),
  };
}

const CEO_NO_PROJECT_LABEL = "Bureau du CEO : aucun projet";

/** Une carte par bureau, dans l'ordre des bureaux. */
export function toOfficeCards(
  offices: readonly Office[],
  agentsByOffice: Roster,
): OfficeCardView[] {
  return offices.map((office) => {
    const agents = agentsByOffice[office.id] ?? [];
    return {
      id: office.id,
      kind: office.kind,
      name: office.name,
      project: office.workingDirectory,
      projectLine: hasProject(office)
        ? office.workingDirectory
        : isCeoOffice(office)
          ? CEO_NO_PROJECT_LABEL
          : null,
      ambiance: office.ambiance,
      seats: office.seats,
      seatsLabel: isCeoOffice(office) ? null : seatsLabel(agents.length, office.seats),
      avatars: agents.map(toAvatar),
      // Règle du domaine ; les tâches ne sont connues que du serveur, qui reste l'autorité.
      editable: !isCeoOffice(office),
      badge: officeBadge(office),
      guidelineCount: office.guidelines.length,
      needsProject: !isCeoOffice(office) && !hasProject(office),
      canClose:
        ensureOfficeNotCeo(office).ok &&
        ensureOfficeCanClose({ agents: agents.length, tasks: 0 }).ok,
    };
  });
}

export const CHOOSE_PROJECT_LABEL = "Choisir un projet";

/** Choisir le projet demande le dossier d'un ordinateur relié : sinon, on l'explique. */
export function chooseProjectView({ linked }: { linked: boolean }): {
  canChoose: boolean;
  explanation: string | null;
} {
  return linked
    ? { canChoose: true, explanation: null }
    : {
        canChoose: false,
        explanation:
          "Reliez votre ordinateur pour choisir un dossier : le projet se choisit depuis ses dossiers.",
      };
}
