import type { AgentActivity, Id, TaskStatus } from "@open-space/shared/domain";
import type { Agent } from "../domain/agent";
import type { Office } from "../domain/office";
import {
  isBlockingFailure,
  isRunningElsewhere,
  isTransientRejection,
  type TaskFailure,
  type TaskView,
} from "../domain/task";
import type { CeoRequestEntry } from "../application/ceo-delegation";
import { ASK_CEO_LABEL, ceoEntryLine, decisionTrace, type DecisionTrace } from "./ceo-view";
import { avatarBackground } from "./office-cards-view";

/**
 * Modèle de vue du tableau des tâches : fonctions pures, sans React ni navigateur. Le tableau a
 * besoin de l'activité en direct (contexte `agent-sessions`) et des tâches (`organisation`) : la
 * composition (`src/app`) lui passe ces données sous des formes structurelles (`BoardLive`), sans
 * import entre contextes.
 */

/** Largeur (px) sous laquelle les colonnes deviennent des onglets (comme le tiroir « Mon équipe »). */
export const BOARD_TABS_BELOW = 820;

export const boardLayout = (viewportWidth: number): "columns" | "tabs" =>
  viewportWidth < BOARD_TABS_BELOW ? "tabs" : "columns";

/** Ce que fait un agent en ce moment (forme structurelle de `LiveActivity`). */
export interface ActivityInfo {
  readonly agentId: Id;
  readonly taskId: Id;
  readonly activity: AgentActivity;
  readonly detail?: string;
}

/** Ce que le tableau sait du travail en direct, calculé par la composition. */
export interface BoardLive {
  /** Activité par agent. */
  readonly activities: Readonly<Record<Id, ActivityInfo>>;
  /** Demandes d'accord en attente (agent et tâche concernés). */
  readonly permissions: readonly { readonly agentId: Id; readonly taskId: Id }[];
  /** Tâches en cours dont l'ordinateur n'est plus relié. */
  readonly disconnectedTaskIds: readonly Id[];
  /** L'ordinateur est relié : sinon rien ne démarre. */
  readonly linked: boolean;
}

/** Ce que le tableau sait du CEO (#88) : son bureau et son agent, et l'avancement de ses décisions. */
export interface BoardCeoInfo {
  readonly officeId: Id | null;
  readonly agentId: Id | null;
  readonly requests: Readonly<Record<Id, CeoRequestEntry>>;
}

const NO_CEO: BoardCeoInfo = { officeId: null, agentId: null, requests: {} };

/** Action de la carte envers le CEO : lui confier la tâche, ou rouvrir sa proposition / son repli. */
export type CeoCardAction =
  | { readonly kind: "ask"; readonly label: string }
  | { readonly kind: "open"; readonly label: string };

export type LineTone = "live" | "waiting" | "info" | "warning" | "alert";

/** Ligne d'état d'une carte : pastille d'activité, attente, motif d'échec. */
export interface LineView {
  readonly tone: LineTone;
  readonly text: string;
}

export interface AgentChip {
  readonly id: Id;
  readonly name: string;
  readonly initial: string;
  readonly color: string;
  readonly background: string;
}

/** Actions proposées sur la carte (le serveur reste l'autorité : il peut refuser). */
export interface CardActions {
  /** « Confier à… » (Backlog). */
  readonly assign: boolean;
  /** « Retirer l'agent » (À faire). */
  readonly unassign: boolean;
  /** « Voir le résultat » (À valider). */
  readonly viewResult: boolean;
  /** « Relancer » (échec qui bloque la répartition). */
  readonly retry: boolean;
  /** « Remettre à faire » (En cours bloquée). */
  readonly reset: boolean;
  readonly edit: boolean;
  readonly remove: boolean;
}

export interface CardView {
  readonly id: Id;
  readonly title: string;
  readonly description: string;
  readonly status: TaskStatus;
  readonly officeId: Id;
  /** Vide quand le bureau a disparu. */
  readonly officeName: string;
  readonly agent: AgentChip | null;
  readonly line: LineView | null;
  /** « 10 h 12 » sur une tâche terminée. */
  readonly doneAt: string | null;
  /** Carte atténuée (Terminé). */
  readonly dimmed: boolean;
  /** Peut être glissée (Backlog et À faire : confier / retirer l'agent). */
  readonly draggable: boolean;
  readonly actions: CardActions;
  /** Décision du CEO, gardée dans le détail de la tâche. */
  readonly decision: DecisionTrace | null;
  readonly ceo: { readonly action: CeoCardAction | null };
}

export interface ColumnView {
  readonly status: TaskStatus;
  readonly title: string;
  readonly subtitle: string;
  readonly count: number;
  /** « Backlog, 3 tâches » : nom accessible de la colonne. */
  readonly label: string;
  readonly cards: readonly CardView[];
}

export interface OfficeFilterChip {
  readonly officeId: Id | null;
  readonly label: string;
  readonly pressed: boolean;
}

export interface BoardView {
  readonly filters: readonly OfficeFilterChip[];
  readonly columns: readonly ColumnView[];
}

export const COLUMNS: readonly {
  readonly status: TaskStatus;
  readonly title: string;
  readonly subtitle: string;
}[] = [
  { status: "backlog", title: "Backlog", subtitle: "Idées à préparer" },
  { status: "todo", title: "À faire", subtitle: "Confiées, en attente" },
  { status: "in_progress", title: "En cours", subtitle: "Ils y travaillent" },
  { status: "review", title: "À valider", subtitle: "Résultat prêt" },
  { status: "done", title: "Terminé", subtitle: "Validé" },
];

/** « 10 h 05 » : heure locale, minutes sur deux chiffres. */
export function clockLabel(timestamp: number): string {
  const date = new Date(timestamp);
  return `${date.getHours()} h ${String(date.getMinutes()).padStart(2, "0")}`;
}

const ACTIVITY_LINES: Record<AgentActivity, LineView> = {
  idle: { tone: "live", text: "Au travail…" },
  thinking: { tone: "live", text: "Réfléchit…" },
  reading: { tone: "live", text: "Lit les fichiers…" },
  editing: { tone: "live", text: "Écrit du code…" },
  running_command: { tone: "live", text: "Lance une commande…" },
  waiting_permission: { tone: "waiting", text: "✋ Attend votre accord" },
  done: { tone: "live", text: "Termine…" },
  error: { tone: "live", text: "Rencontre un problème…" },
};

export const toActivityLine = (activity: AgentActivity): LineView => ACTIVITY_LINES[activity];

const WAITING_LINE: LineView = { tone: "waiting", text: "✋ Attend votre accord" };

function failureLine(failure: TaskFailure, agentName: string): LineView {
  switch (failure.kind) {
    case "failed":
      return {
        tone: "alert",
        text:
          failure.reason === "interrupted"
            ? "Interrompue avant la fin."
            : failure.reason === "max_turns"
              ? "S'est arrêté : trop d'étapes sans conclure."
              : "Un problème est survenu pendant le travail.",
      };
    case "rejected":
      if (!isTransientRejection(failure)) {
        return { tone: "alert", text: "Dossier du projet introuvable : vérifiez le bureau." };
      }
      return failure.reason === "agent_busy"
        ? { tone: "info", text: `${agentName} est occupé(e) : nouvel essai automatique.` }
        : { tone: "info", text: "Trop d'agents au travail : nouvel essai automatique." };
    case "lost":
      return { tone: "alert", text: "La session a été perdue (ordinateur déconnecté)." };
    case "running_elsewhere":
      return { tone: "warning", text: "Tourne déjà sur l'ordinateur : en attente de sa fin." };
  }
}

/** Une tâche occupe son agent : en cours, ou qui tourne déjà ailleurs (comme pour la répartition). */
const occupiesAgent = (task: TaskView): boolean =>
  task.status === "in_progress" || isRunningElsewhere(task);

const byAge = (a: TaskView, b: TaskView): number =>
  a.createdAt - b.createdAt || a.id.localeCompare(b.id);

/** Une tâche à faire qui passera avant : même agent, plus ancienne, pas bloquée par un échec. */
const waitsBehind = (task: TaskView, tasks: readonly TaskView[]): boolean =>
  tasks.some(
    (other) =>
      other.id !== task.id &&
      other.agentId === task.agentId &&
      other.status === "todo" &&
      (other.failure === null ||
        isTransientRejection(other.failure) ||
        isRunningElsewhere(other)) &&
      byAge(other, task) < 0,
  );

function todoLine(
  task: TaskView,
  tasks: readonly TaskView[],
  agentName: string,
  live: BoardLive,
): LineView {
  if (task.failure) return failureLine(task.failure, agentName);
  if (!live.linked) return { tone: "warning", text: "En attente : ordinateur à relier" };
  const agentWorking = tasks.some(
    (other) => other.id !== task.id && other.agentId === task.agentId && occupiesAgent(other),
  );
  if (agentWorking || waitsBehind(task, tasks)) {
    return { tone: "info", text: `Démarre dès que ${agentName} a fini` };
  }
  return { tone: "info", text: "Démarre dans un instant" };
}

function runningLine(task: TaskView, live: BoardLive): LineView {
  if (live.disconnectedTaskIds.includes(task.id)) {
    return { tone: "alert", text: "Ordinateur déconnecté" };
  }
  if (live.permissions.some((request) => request.taskId === task.id)) return WAITING_LINE;
  const activity = task.agentId === null ? undefined : live.activities[task.agentId];
  return activity && activity.taskId === task.id
    ? toActivityLine(activity.activity)
    : toActivityLine("idle");
}

function lineFor(
  task: TaskView,
  tasks: readonly TaskView[],
  agentName: string,
  live: BoardLive,
): LineView | null {
  if (task.status === "todo") return todoLine(task, tasks, agentName, live);
  if (task.status === "in_progress") return runningLine(task, live);
  return null;
}

const toChip = (agent: Agent): AgentChip => ({
  id: agent.id,
  name: agent.name,
  initial: agent.name.trim().charAt(0).toLocaleUpperCase("fr") || "?",
  color: agent.appearance.color,
  background: avatarBackground(agent.appearance.color),
});

/** La tâche attend le CEO : dans son bureau (en attente de sa décision, ou notée dans son Backlog). */
function isWithCeo(task: TaskView, ceo: BoardCeoInfo): boolean {
  return ceo.officeId !== null && task.officeId === ceo.officeId && task.status !== "done";
}

function ceoActionFor(
  task: TaskView,
  ceo: BoardCeoInfo,
  entry: CeoRequestEntry | undefined,
): CeoCardAction | null {
  if (!isWithCeo(task, ceo) || (task.status !== "todo" && task.status !== "backlog")) return null;
  switch (entry?.phase) {
    case "queued":
    case "thinking":
    case "assigned":
      return null;
    case "proposal":
    case "assigning":
      return { kind: "open", label: "Voir la proposition du CEO" };
    case "hire":
      return { kind: "open", label: "Voir la suggestion du CEO" };
    case "failed":
      return { kind: "open", label: "Que faire ?" };
    default:
      return { kind: "ask", label: ASK_CEO_LABEL };
  }
}

function actionsFor(task: TaskView, withCeo: boolean): CardActions {
  const { status } = task;
  return {
    // Une tâche du bureau du CEO se confie au CEO (ou se range), pas à un agent du bureau.
    assign: status === "backlog" && !withCeo,
    // Une tâche qui tourne déjà ailleurs n'est pas retirable : le serveur refuserait.
    unassign: status === "todo" && !isRunningElsewhere(task) && !withCeo,
    viewResult: status === "review",
    retry:
      status === "todo" &&
      task.failure !== null &&
      isBlockingFailure(task.failure) &&
      !isRunningElsewhere(task),
    reset: status === "in_progress",
    edit: status === "backlog" || status === "todo",
    // Comme « Retirer l'agent » : une tâche qui tourne ailleurs n'est pas supprimable (le serveur refuserait).
    remove: status !== "in_progress" && !isRunningElsewhere(task),
  };
}

function toCard(
  task: TaskView,
  input: {
    tasks: readonly TaskView[];
    offices: readonly Office[];
    agents: readonly Agent[];
    live: BoardLive;
    ceo: BoardCeoInfo;
  },
): CardView {
  const agent = input.agents.find((candidate) => candidate.id === task.agentId);
  const withCeo = isWithCeo(task, input.ceo) && task.status !== "backlog";
  const entry = input.ceo.requests[task.id];
  // Après la décision, la carte parle de l'agent (l'ancien statut « attend le CEO » n'a plus lieu).
  const assigneeName = (id: Id) =>
    input.agents.find((candidate) => candidate.id === id)?.name ?? null;
  return {
    id: task.id,
    title: task.title,
    description: task.description,
    status: task.status,
    officeId: task.officeId,
    officeName: input.offices.find((office) => office.id === task.officeId)?.name ?? "",
    agent: agent ? toChip(agent) : null,
    line: withCeo
      ? ceoEntryLine(entry)
      : lineFor(task, input.tasks, agent?.name ?? "l'agent", input.live),
    doneAt: task.status === "done" ? clockLabel(task.updatedAt) : null,
    dimmed: task.status === "done",
    draggable:
      !isWithCeo(task, input.ceo) &&
      (task.status === "backlog" || (task.status === "todo" && !isRunningElsewhere(task))),
    actions: actionsFor(task, isWithCeo(task, input.ceo)),
    // La trace n'a de sens que tant que la tâche est chez l'agent désigné (pas après réaffectation).
    decision:
      task.ceoDecision && task.ceoDecision.agentId === task.agentId
        ? decisionTrace(task.ceoDecision, assigneeName(task.ceoDecision.agentId))
        : null,
    ceo: { action: ceoActionFor(task, input.ceo, entry) },
  };
}

const countLabel = (title: string, count: number): string =>
  `${title}, ${count === 0 ? "aucune tâche" : count === 1 ? "1 tâche" : `${count} tâches`}`;

/** Terminé : le plus récent d'abord ; les autres colonnes : les plus anciennes d'abord. */
const order = (status: TaskStatus) => (a: TaskView, b: TaskView) =>
  status === "done" ? b.updatedAt - a.updatedAt || byAge(a, b) : byAge(a, b);

/** Le tableau : puces de filtre et cinq colonnes (le filtre réduit cartes et nombres). */
export function taskBoardView(input: {
  tasks: readonly TaskView[];
  offices: readonly Office[];
  agents: readonly Agent[];
  officeFilter: Id | null;
  live: BoardLive;
  /** Le CEO et ses décisions (#88) ; absent : aucune tâche n'est traitée comme celle du CEO. */
  ceo?: BoardCeoInfo;
}): BoardView {
  const { tasks, offices, officeFilter } = input;
  const ceo = input.ceo ?? NO_CEO;
  const shown = tasks.filter((task) => officeFilter === null || task.officeId === officeFilter);
  return {
    filters:
      offices.length < 2
        ? []
        : [
            { officeId: null, label: "Tous les bureaux", pressed: officeFilter === null },
            ...offices.map((office) => ({
              officeId: office.id,
              label: office.name,
              pressed: officeFilter === office.id,
            })),
          ],
    columns: COLUMNS.map(({ status, title, subtitle }) => {
      // Les cartes se lisent sur toutes les tâches : « Démarre dès que… » ne dépend pas du filtre.
      const cards = shown
        .filter((task) => task.status === status)
        .sort(order(status))
        .map((task) => toCard(task, { ...input, tasks, ceo }));
      return {
        status,
        title,
        subtitle,
        count: cards.length,
        label: countLabel(title, cards.length),
        cards,
      };
    }),
  };
}

/** Le filtre garde un bureau qui existe encore ; sinon retour à « Tous les bureaux ». */
export function reconcileOfficeFilter(filter: Id | null, offices: readonly Office[]): Id | null {
  return filter !== null && offices.some((office) => office.id === filter) ? filter : null;
}

/** Ce que fait le dépôt d'une carte sur une colonne. */
export type DropDecision =
  | { readonly kind: "choose-agent" }
  | { readonly kind: "unassign" }
  | { readonly kind: "ignore" }
  | { readonly kind: "refused"; readonly message: string };

export const DROP_REFUSED_MESSAGE =
  "Une carte ne se déplace que du Backlog vers « À faire » (pour la confier) ou en sens inverse. Le reste suit le travail des agents.";

export function dropDecision(from: TaskStatus, to: TaskStatus): DropDecision {
  if (from === to) return { kind: "ignore" };
  if (from === "backlog" && to === "todo") return { kind: "choose-agent" };
  if (from === "todo" && to === "backlog") return { kind: "unassign" };
  return { kind: "refused", message: DROP_REFUSED_MESSAGE };
}

/** Message du tableau quand seules les tâches sont illisibles (bureaux et agents restent disponibles). */
export const TASKS_UNAVAILABLE_TITLE = "Tâches indisponibles";
export const TASKS_UNAVAILABLE_DETAIL =
  "Les tâches ne peuvent pas être chargées. Les bureaux et les agents restent disponibles.";
/** Annonce quand la liste est tronquée (plafond de pages atteint). */
export const TASKS_TRUNCATED_NOTICE =
  "La liste est incomplète : seules les tâches les plus anciennes sont affichées.";

/**
 * Ce que le tableau montre : le chargement et l'indisponibilité de l'Organisation passent avant ; une
 * Organisation prête dont les tâches sont illisibles rend le tableau indisponible (« Réessayer »).
 */
export function boardAvailability(
  status: "loading" | "ready" | "unavailable",
  tasksStatus: "ready" | "unavailable",
): "loading" | "ready" | "unavailable" {
  if (status !== "ready") return status;
  return tasksStatus === "ready" ? "ready" : "unavailable";
}
