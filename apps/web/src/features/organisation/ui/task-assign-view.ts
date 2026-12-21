import type { Id } from "@open-space/shared/domain";
import type { Agent } from "../domain/agent";
import type { Office } from "../domain/office";
import type { TaskView } from "../domain/task";
import { foldForSearch } from "@/shared/text/fold-for-search";
import { avatarBackground } from "./office-cards-view";

/** Un agent proposé dans « À qui la confier ? », avec sa disponibilité en mots simples. */
export interface AgentChoice {
  readonly agentId: Id;
  readonly name: string;
  /** Rôle de l'agent ; vide : la ligne n'est pas affichée. */
  readonly role: string;
  readonly initial: string;
  readonly color: string;
  readonly background: string;
  readonly busy: boolean;
  /** « Libre · peut commencer tout de suite » ou « Occupé(e) · commencera après « … » ». */
  readonly detail: string;
  /** C'est déjà l'agent de la tâche (changement d'agent d'une tâche à faire). */
  readonly current: boolean;
}

const byAge = (a: TaskView, b: TaskView): number =>
  a.createdAt - b.createdAt || a.id.localeCompare(b.id);

function availability(
  agent: Agent,
  task: Pick<TaskView, "id">,
  tasks: readonly TaskView[],
  permissions: readonly { readonly taskId: Id }[],
): { busy: boolean; detail: string } {
  const own = tasks.filter((other) => other.agentId === agent.id && other.id !== task.id);
  const working = own.filter((other) => other.status === "in_progress").sort(byAge)[0];
  if (working) {
    return permissions.some((request) => request.taskId === working.id)
      ? { busy: true, detail: "Occupé(e) · attend votre accord" }
      : { busy: true, detail: `Occupé(e) · commencera après « ${working.title} »` };
  }
  const queued = own.filter((other) => other.status === "todo").sort(byAge)[0];
  if (queued) return { busy: true, detail: `Occupé(e) · commencera après « ${queued.title} »` };
  return { busy: false, detail: "Libre · peut commencer tout de suite" };
}

/** Les agents du bureau de la tâche, dans l'ordre, libres ou occupés. */
export function agentChoices(input: {
  task: Pick<TaskView, "id" | "officeId" | "agentId">;
  agents: readonly Agent[];
  tasks: readonly TaskView[];
  permissions: readonly { readonly taskId: Id }[];
}): AgentChoice[] {
  const { task, agents, tasks, permissions } = input;
  return agents
    .filter((agent) => agent.officeId === task.officeId)
    .map((agent) => ({
      agentId: agent.id,
      name: agent.name,
      role: agent.role.trim(),
      initial: agent.name.trim().charAt(0).toLocaleUpperCase("fr") || "?",
      color: agent.appearance.color,
      background: avatarBackground(agent.appearance.color),
      ...availability(agent, task, tasks, permissions),
      current: agent.id === task.agentId,
    }));
}

export interface AssignPrompt {
  readonly title: string;
  readonly subtitle: string;
  /** Message à la place de la liste quand le bureau n'a aucun agent. */
  readonly empty: string | null;
}

export function assignPrompt(
  office: Pick<Office, "name"> | null,
  choiceCount: number,
): AssignPrompt {
  return {
    title: "À qui la confier ?",
    subtitle: `Agents du ${office?.name ?? "bureau"}`,
    empty:
      choiceCount === 0 ? "Aucun agent dans ce bureau : embauchez-en un depuis la Boutique." : null,
  };
}

/** Choix proposé d'emblée : le premier agent libre, sinon le premier ; `null` sans agent. */
export function firstChoice(choices: readonly Pick<AgentChoice, "busy">[]): number | null {
  if (choices.length === 0) return null;
  const free = choices.findIndex((choice) => !choice.busy);
  return free === -1 ? 0 : free;
}

/**
 * Navigation au clavier dans une liste de choix (agents, onglets) : flèches (avec retour au début
 * ou à la fin), Début, Fin. `null` : cette touche ne déplace rien.
 */
export function moveChoice({
  index,
  count,
  key,
}: {
  index: number;
  count: number;
  key: string;
}): number | null {
  if (count <= 0) return null;
  switch (key) {
    case "ArrowDown":
    case "ArrowRight":
      return (index + 1) % count;
    case "ArrowUp":
    case "ArrowLeft":
      return (index - 1 + count) % count;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

/** À partir de ce nombre d'agents, la liste propose un champ « Rechercher un agent ». */
export const SEARCH_THRESHOLD = 8;

/**
 * Libellé unique d'un agent : « Nom · Rôle » (ou « Nom · Rôle · Bureau »). Un rôle ou un bureau vide
 * est omis, sans séparateur orphelin.
 */
export function agentLabel(
  agent: { readonly name: string; readonly role: string },
  options: { readonly office?: string } = {},
): string {
  return [agent.name, agent.role, options.office]
    .map((part) => part?.trim() ?? "")
    .filter((part) => part !== "")
    .join(" · ");
}

/** Les choix dont le nom ou le rôle contient la recherche (accents et majuscules ignorés). */
export function filterAgentChoices<T extends Pick<AgentChoice, "name" | "role">>(
  choices: readonly T[],
  query: string,
): T[] {
  const wanted = foldForSearch(query);
  if (wanted === "") return [...choices];
  return choices.filter(
    (choice) =>
      foldForSearch(choice.name).includes(wanted) || foldForSearch(choice.role).includes(wanted),
  );
}
