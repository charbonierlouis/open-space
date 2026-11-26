import type { Id } from "@open-space/shared/domain";
import type { Agent } from "../domain/agent";
import type { Ambiance } from "../domain/ambiance";
import type { Office } from "../domain/office";
import type { Roster } from "../domain/roster";
import { ensureOfficeCanClose } from "../domain/staffing";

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
  readonly name: string;
  /** Le projet : le dossier du dépôt, relatif à la racine des espaces de travail. */
  readonly project: string;
  readonly ambiance: Ambiance;
  readonly seats: number;
  readonly seatsLabel: string;
  readonly avatars: readonly AvatarView[];
  /** Fermer est possible côté navigateur : aucun agent (les tâches ne sont connues que du serveur). */
  readonly canClose: boolean;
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

/** Une carte par bureau, dans l'ordre des bureaux. */
export function toOfficeCards(
  offices: readonly Office[],
  agentsByOffice: Roster,
): OfficeCardView[] {
  return offices.map((office) => {
    const agents = agentsByOffice[office.id] ?? [];
    return {
      id: office.id,
      name: office.name,
      project: office.workingDirectory,
      ambiance: office.ambiance,
      seats: office.seats,
      seatsLabel: seatsLabel(agents.length, office.seats),
      avatars: agents.map(toAvatar),
      // Règle du domaine ; les tâches ne sont connues que du serveur, qui reste l'autorité.
      canClose: ensureOfficeCanClose({ agents: agents.length, tasks: 0 }).ok,
    };
  });
}
