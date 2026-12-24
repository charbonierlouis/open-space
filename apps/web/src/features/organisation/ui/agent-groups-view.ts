import type { Id } from "@open-space/shared/domain";
import type { AgentGroupFailure } from "../application/agent-groups-from-browser";
import type { Agent } from "../domain/agent";
import {
  groupAvailability,
  memberOrder,
  type AgentGroup,
  type GroupAvailability,
} from "../domain/agent-group";
import { isCeoOffice } from "../domain/ceo";
import type { Office } from "../domain/office";
import type { Roster } from "../domain/roster";
import type { TaskView } from "../domain/task";
import { NOT_READY_MESSAGE } from "./office-errors-view";

/** Présentation des groupes d'agents (#414, #416) : textes et décisions de l'écran, sans React. */

export const ORDER_HINT = "Si plusieurs sont libres, le premier ajouté prend la tâche.";
export const WAITING_FOR_MEMBER = "En attente d'un agent du groupe";

const plural = (count: number, word: string): string => `${count} ${word}${count > 1 ? "s" : ""}`;

export interface AvailabilityLine {
  readonly text: string;
  readonly tone: "success" | "warning";
}

function membersText({ members, free }: GroupAvailability, none: readonly [string, string]) {
  if (members === 1) return `1 membre, ${free === 1 ? "libre" : none[0]}`;
  if (free === 0) return `${members} membres, ${none[1]}`;
  return free === members
    ? `${members} membres, tous libres`
    : `${members} membres, dont ${plural(free, "libre")}`;
}

/** « 3 membres, dont 1 libre · 1 tâche en attente », ou ce qui manque à un groupe vide. */
export function availabilityLine(availability: GroupAvailability): AvailabilityLine {
  const { members, free, waiting } = availability;
  const state =
    members === 0
      ? "Groupe vide : ajoutez un agent"
      : membersText(availability, ["occupé", "tous occupés"]);
  return {
    text: waiting === 0 ? state : `${state} · ${plural(waiting, "tâche")} en attente`,
    tone: free > 0 ? "success" : "warning",
  };
}

/** Un groupe proposé comme destinataire : vide, il est affiché avec sa raison mais pas choisissable. */
export function choiceLine(
  availability: GroupAvailability,
): AvailabilityLine & { readonly disabled: boolean } {
  const { members, free } = availability;
  if (members === 0) {
    return { text: "Aucun membre : ajoutez un agent", tone: "warning", disabled: true };
  }
  const text = membersText(availability, ["pas libre", "aucun libre"]);
  return free === 0
    ? { text: `${text} · elle attendra`, tone: "warning", disabled: false }
    : { text, tone: "success", disabled: false };
}

/** Un groupe proposé dans « Confier à… » (#416). */
export interface GroupChoice {
  readonly groupId: Id;
  readonly name: string;
  readonly text: string;
  readonly tone: AvailabilityLine["tone"];
  readonly disabled: boolean;
  /** La tâche attend déjà ce groupe. */
  readonly current: boolean;
}

/** Les groupes du bureau de la tâche ; un groupe vide est montré, avec sa raison. */
export function groupChoices(input: {
  task: { readonly officeId: Id; readonly groupId: Id | null };
  groups: readonly AgentGroup[];
  tasks: readonly TaskView[];
}): GroupChoice[] {
  return input.groups
    .filter((group) => group.officeId === input.task.officeId)
    .map((group) => ({
      groupId: group.id,
      name: group.name,
      ...choiceLine(groupAvailability(group, input.tasks)),
      current: group.id === input.task.groupId,
    }));
}

/** « Groupe Développeurs » tant que personne ne tient la tâche, puis « Lina · Développeurs ». */
export function assigneeLabel(
  task: Pick<TaskView, "groupId">,
  agent: Pick<Agent, "name"> | null,
  groups: readonly Pick<AgentGroup, "id" | "name">[],
): string | null {
  if (task.groupId === null) return agent?.name ?? null;
  const name = groups.find((group) => group.id === task.groupId)?.name;
  if (agent) return name === undefined ? agent.name : `${agent.name} · ${name}`;
  return name === undefined ? "Groupe" : `Groupe ${name}`;
}

/** Annonce après « Confier à… ». */
export const assignedMessage = (
  title: string,
  to: { readonly agent: string } | { readonly group: string },
): string =>
  "agent" in to
    ? `« ${title} » est confiée à ${to.agent}.`
    : `« ${title} » est confiée au groupe « ${to.group} » : le premier agent libre la prend.`;

export interface GroupCardView {
  readonly id: Id;
  readonly name: string;
  /** « Développement · Lina, Sam, Noé », membres dans l'ordre d'ajout. */
  readonly members: string;
  readonly availability: AvailabilityLine;
}

export function groupCards(input: {
  offices: readonly Office[];
  agentsByOffice: Roster;
  groups: readonly AgentGroup[];
  tasks: readonly TaskView[];
  /** `null` : tous les bureaux. */
  officeId: Id | null;
}): GroupCardView[] {
  const { offices, agentsByOffice, groups, tasks, officeId } = input;
  return groups
    .filter((group) => officeId === null || group.officeId === officeId)
    .map((group) => {
      const agents = agentsByOffice[group.officeId] ?? [];
      const names = group.memberIds.flatMap(
        (id) => agents.find((agent) => agent.id === id)?.name ?? [],
      );
      const office = offices.find((known) => known.id === group.officeId);
      return {
        id: group.id,
        name: group.name,
        members: `${office?.name ?? "Bureau"} · ${names.length === 0 ? "aucun membre" : names.join(", ")}`,
        availability: availabilityLine(groupAvailability(group, tasks)),
      };
    });
}

export function groupsSummary(groups: readonly AgentGroup[], tasks: readonly TaskView[]): string {
  if (groups.length === 0) return "Aucun groupe";
  const waiting = groups.reduce((sum, group) => sum + groupAvailability(group, tasks).waiting, 0);
  const count = plural(groups.length, "groupe");
  return waiting === 0 ? count : `${count} · ${plural(waiting, "tâche")} en attente`;
}

/** Bureaux où créer un groupe : tous, sauf celui du CEO. */
export const groupOffices = (offices: readonly Office[]): Office[] =>
  offices.filter((office) => !isCeoOffice(office));

export const toggleMember = (chosen: readonly Id[], agentId: Id): Id[] =>
  chosen.includes(agentId) ? chosen.filter((id) => id !== agentId) : [...chosen, agentId];

export interface MemberChoice {
  readonly id: Id;
  readonly name: string;
  readonly checked: boolean;
  /** « Développeuse · n° 1 » : le rang que le membre aura dans le groupe enregistré. */
  readonly detail: string;
}

export function memberChoices(
  agents: readonly Agent[],
  saved: readonly Id[],
  chosen: readonly Id[],
): MemberChoice[] {
  const order = memberOrder(saved, chosen);
  return agents.map(({ id, name, role }) => {
    const rank = order.indexOf(id);
    const parts = [role.trim(), rank === -1 ? "" : `n° ${rank + 1}`];
    return {
      id,
      name,
      checked: rank !== -1,
      detail: parts.filter((part) => part !== "").join(" · "),
    };
  });
}

export interface DeletionView {
  readonly allowed: boolean;
  readonly title: string;
  readonly body: string;
  /** Les tâches qui empêchent la suppression. */
  readonly tasks: readonly { readonly id: Id; readonly title: string; readonly state: string }[];
}

function openTaskState(task: TaskView, agents: readonly Agent[]): string {
  const agent = agents.find((known) => known.id === task.agentId);
  if (!agent) return WAITING_FOR_MEMBER;
  const status = task.status === "review" ? "À valider" : "En cours";
  return `${status} · ${agent.name}`;
}

/** Même règle que le serveur (`ensureGroupDeletable`), dite avant de demander la confirmation. */
export function deletionView(
  group: Pick<AgentGroup, "id" | "name">,
  tasks: readonly TaskView[],
  agents: readonly Agent[],
): DeletionView {
  const open = tasks.filter((task) => task.groupId === group.id && task.status !== "done");
  if (open.length === 0) {
    return {
      allowed: true,
      title: `Supprimer « ${group.name} » ?`,
      body: "Ses membres restent dans l'équipe. Cette suppression est définitive.",
      tasks: [],
    };
  }
  const many = open.length > 1;
  return {
    allowed: false,
    title: `Impossible de supprimer « ${group.name} »`,
    body: many
      ? `${open.length} tâches de ce groupe ne sont pas terminées. Terminez-les ou confiez-les à un autre destinataire, puis réessayez.`
      : "1 tâche de ce groupe n'est pas terminée. Terminez-la ou confiez-la à un autre destinataire, puis réessayez.",
    tasks: open.map((task) => ({
      id: task.id,
      title: task.title,
      state: openTaskState(task, agents),
    })),
  };
}

export interface GroupFailureView {
  /** Champ sous lequel afficher le message ; `null` : message général. */
  readonly field: "name" | null;
  readonly message: string;
}

export function describeGroupFailure(failure: AgentGroupFailure): GroupFailureView {
  const general = (message: string): GroupFailureView => ({ field: null, message });
  switch (failure.kind) {
    case "invalid":
      return { field: "name", message: failure.message };
    case "unavailable":
      return general(
        "Le serveur n'a pas répondu : l'action a peut-être été prise en compte (la liste a été relue).",
      );
    case "not_ready":
      return general(NOT_READY_MESSAGE);
    case "rejected":
      if (failure.code === "group_name_taken") {
        return {
          field: "name",
          message: "Ce groupe existe déjà dans ce bureau. Choisissez un autre nom.",
        };
      }
      if (failure.code === "not_found") {
        return general("Ce groupe n'existe plus. La liste est à jour.");
      }
      return failure.field === "name"
        ? { field: "name", message: failure.message }
        : general(failure.message);
  }
}

/** Avant de déplacer un agent : les groupes de son bureau qu'il quittera (`null` : aucun). */
export function leavingGroupsNotice(
  agent: Pick<Agent, "id" | "name" | "officeId">,
  officeId: Id | null,
  groups: readonly AgentGroup[],
): string | null {
  if (officeId === agent.officeId) return null;
  const names = groups
    .filter((group) => group.officeId !== officeId && group.memberIds.includes(agent.id))
    .map((group) => `« ${group.name} »`);
  if (names.length === 0) return null;
  const list =
    names.length === 1 ? names[0]! : `${names.slice(0, -1).join(", ")} et ${names.at(-1)!}`;
  const word = names.length === 1 ? "le groupe" : "les groupes";
  return `En changeant de bureau, ${agent.name} quittera ${word} ${list}.`;
}
