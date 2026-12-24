import type { Id } from "@open-space/shared/domain";
import type { Agent } from "./agent";
import { isCeoAgent, isCeoOffice } from "./ceo";
import { MAX_NAME_LENGTH, type Creation, type Timestamps } from "./entity";
import { conflict, invalid, unknownReference, type OrganisationError } from "./errors";
import type { Office } from "./office";
import { ok, type Result } from "./result";
import { isWorkedOn, type Task } from "./task";

/**
 * Groupe d'agents (#413) : des agents d'un même bureau qui savent faire le même travail. Un agent
 * peut être dans plusieurs groupes ; un groupe peut être vide. `memberIds` suit l'ordre d'ajout, qui
 * départagera les membres libres (#415).
 */
export interface AgentGroup extends Timestamps {
  readonly id: Id;
  readonly officeId: Id;
  readonly name: string;
  readonly memberIds: readonly Id[];
}

export interface AgentGroupDraft {
  readonly name: string;
  readonly memberIds: readonly Id[];
}

/** Ce qu'il faut connaître pour vérifier un groupe. */
export interface AgentGroupContext {
  readonly office: Pick<Office, "id" | "kind">;
  /** Les groupes du bureau (celui qu'on modifie peut y être). */
  readonly siblings: readonly Pick<AgentGroup, "id" | "name">[];
  /** Les agents de l'entreprise. */
  readonly agents: readonly Pick<Agent, "id" | "kind" | "name" | "officeId">[];
}

/** Forme comparée d'un nom : deux groupes d'un bureau ne peuvent pas avoir la même. */
export const normalizeGroupName = (name: string): string =>
  name.normalize("NFC").trim().toLowerCase();

/** Le nom seul, nettoyé ; qu'il soit déjà pris se vérifie avec les groupes du bureau. */
export function checkGroupName(raw: string): Result<string, OrganisationError> {
  const name = raw.trim();
  if (name === "") return invalid("name", "Donnez un nom au groupe.");
  return name.length > MAX_NAME_LENGTH
    ? invalid("name", `Le nom du groupe dépasse ${MAX_NAME_LENGTH} caractères.`)
    : ok(name);
}

function checkName(
  raw: string,
  groupId: Id,
  siblings: AgentGroupContext["siblings"],
): Result<string, OrganisationError> {
  const checked = checkGroupName(raw);
  if (!checked.ok) return checked;
  const name = checked.value;
  const key = normalizeGroupName(name);
  const taken = siblings.some(
    (other) => other.id !== groupId && normalizeGroupName(other.name) === key,
  );
  return taken
    ? conflict("group_name_taken", "Un groupe de ce bureau porte déjà ce nom.")
    : ok(name);
}

function checkMembers(
  memberIds: readonly Id[],
  { office, agents }: AgentGroupContext,
): Result<readonly Id[], OrganisationError> {
  if (new Set(memberIds).size !== memberIds.length) {
    return invalid("memberIds", "Un agent ne peut être ajouté qu'une fois au groupe.");
  }
  for (const id of memberIds) {
    const agent = agents.find((candidate) => candidate.id === id);
    if (!agent) return unknownReference("memberIds", "Agent introuvable.");
    if (isCeoAgent(agent)) {
      return conflict("ceo_locked", "Le CEO ne peut pas faire partie d'un groupe.");
    }
    if (agent.officeId !== office.id) {
      return conflict("agent_not_in_office", `${agent.name} ne travaille pas dans ce bureau.`);
    }
  }
  return ok([...memberIds]);
}

/** Crée un groupe dans un bureau, vide ou non ; refusé dans le bureau du CEO. */
export function createAgentGroup(
  { id, now }: Creation,
  draft: AgentGroupDraft,
  context: AgentGroupContext,
): Result<AgentGroup, OrganisationError> {
  if (isCeoOffice(context.office)) {
    return conflict("ceo_office_locked", "Le bureau du CEO n'a pas de groupe d'agents.");
  }
  const name = checkName(draft.name, id, context.siblings);
  if (!name.ok) return name;
  const members = checkMembers(draft.memberIds, context);
  if (!members.ok) return members;
  return ok({
    id,
    officeId: context.office.id,
    name: name.value,
    memberIds: members.value,
    createdAt: now,
    updatedAt: now,
  });
}

/**
 * Renomme le groupe et / ou remplace ses membres. L'ordre demandé ne compte que pour les nouveaux :
 * les membres conservés gardent leur place, les nouveaux passent à la suite.
 */
export function reviseAgentGroup(
  group: AgentGroup,
  changes: Partial<AgentGroupDraft>,
  context: AgentGroupContext,
  now: number,
): Result<AgentGroup, OrganisationError> {
  const name = checkName(changes.name ?? group.name, group.id, context.siblings);
  if (!name.ok) return name;
  const members = checkMembers(changes.memberIds ?? group.memberIds, context);
  if (!members.ok) return members;
  const memberIds = memberOrder(group.memberIds, members.value);
  return ok({ ...group, name: name.value, memberIds, updatedAt: now });
}

/** L'ordre d'ajout : les membres conservés gardent leur place, les nouveaux passent à la suite. */
export function memberOrder(saved: readonly Id[], wanted: readonly Id[]): Id[] {
  return [
    ...saved.filter((id) => wanted.includes(id)),
    ...wanted.filter((id) => !saved.includes(id)),
  ];
}

/** Qui, dans un groupe, pourrait prendre une tâche tout de suite, et ce qui l'attend (#414). */
export interface GroupAvailability {
  readonly members: number;
  /** Membres sans tâche en cours ni tâche à faire à leur nom. */
  readonly free: number;
  /** Tâches (ou étapes de workflow) confiées au groupe que personne n'a encore prises. */
  readonly waiting: number;
}

/** Calculé à partir des tâches, jamais enregistré. */
export function groupAvailability(
  group: Pick<AgentGroup, "id" | "memberIds">,
  tasks: readonly Pick<Task, "agentId" | "groupId" | "status" | "pendingQuestion">[],
): GroupAvailability {
  const busy = new Set(
    tasks.filter((task) => task.status === "todo" || isWorkedOn(task)).map((task) => task.agentId),
  );
  return {
    members: group.memberIds.length,
    free: group.memberIds.filter((id) => !busy.has(id)).length,
    waiting: tasks.filter(
      (task) => task.groupId === group.id && task.agentId === null && task.status !== "done",
    ).length,
  };
}

/** Titres cités dans le refus de suppression ; au-delà, « et N autres ». */
const MAX_LISTED_TASKS = 3;

/**
 * Supprimer un groupe (#415) : refusé tant que des tâches pas encore terminées lui sont confiées, en
 * les nommant. `tasks` : les tâches du groupe. Celles déjà terminées perdent seulement sa mention.
 */
export function ensureGroupDeletable(
  tasks: readonly Pick<Task, "title" | "status">[],
): Result<void, OrganisationError> {
  const open = tasks.filter((task) => task.status !== "done");
  if (open.length === 0) return ok(undefined);
  const listed = open.slice(0, MAX_LISTED_TASKS).map((task) => `« ${task.title} »`);
  const more = open.length - listed.length;
  const names = `${listed.join(", ")}${more > 0 ? ` et ${more} autre${more > 1 ? "s" : ""}` : ""}`;
  return conflict(
    "group_has_open_tasks",
    `Ce groupe a encore des tâches : ${names}. Terminez-les ou confiez-les à un autre destinataire.`,
  );
}
