import type { AgentActivity, Id, TaskStatus } from "@open-space/shared/domain";
import type { Agent } from "../domain/agent";
import type { AgentGroup } from "../domain/agent-group";
import {
  dispatchView,
  dispatchWaitReason,
  occupiedSeats,
  selectDispatchable,
} from "../domain/dispatch";
import type { Office } from "../domain/office";
import {
  archivedAt,
  EMPTY_GROUP_MESSAGE,
  isBlockingFailure,
  isAwaitingAnswer,
  isRunningElsewhere,
  isTransientRejection,
  type TaskFailure,
  type TaskView,
} from "../domain/task";
import { isPaused } from "../domain/task-pause";
import type { CeoRequestEntry } from "../application/ceo-delegation";
import { ASK_CEO_LABEL, ceoEntryLine, decisionTrace, type DecisionTrace } from "./ceo-view";
import type { WorkflowRunView } from "../application/workflow-run-api";
import { assigneeLabel, WAITING_FOR_MEMBER } from "./agent-groups-view";
import { avatarBackground } from "./office-cards-view";
import { clockLabel } from "./clock-label";
import { refusedCommandText } from "./refused-command";
import {
  createdByLabel,
  runStartedByLabel,
  createdTasksFrom,
  indexCreatedTasks,
  type CreatedTaskItem,
} from "./agent-origin-view";
import type { UnavailableToolView } from "./tool-link-view";
import { isSessionPending, runCardLine } from "./workflow-run-view";
import { routineCardLabel, type RoutineLabelSource } from "./routine-list-view";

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
  /** Agents au travail en même temps, au plus (réglage et ordinateur relié, #412) ; absent : inconnu. */
  readonly maxAgents?: number;
  /** Limite d'utilisation de Claude atteinte : rien ne démarre avant la remise à zéro. */
  readonly usagePaused?: boolean;
  /** Outils que la session d'une tâche n'a pas chargés (#117), par tâche ; absent : aucun constat. */
  readonly unavailableTools?: Readonly<Record<Id, readonly UnavailableToolView[]>>;
}

/** Ce que le tableau sait du CEO (#88) : son bureau et son agent, et l'avancement de ses décisions. */
export interface BoardCeoInfo {
  readonly officeId: Id | null;
  readonly agentId: Id | null;
  readonly requests: Readonly<Record<Id, CeoRequestEntry>>;
}

const NO_CEO: BoardCeoInfo = { officeId: null, agentId: null, requests: {} };
const NO_RUNS: Readonly<Record<Id, WorkflowRunView>> = {};
const NO_ROUTINES: Readonly<Record<Id, RoutineLabelSource>> = {};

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
  /** « Confier à… » (Backlog, et À faire tant qu'aucun membre du groupe n'a pris la tâche). */
  readonly assign: boolean;
  /** « Retirer l'agent » ou « Retirer le groupe » (À faire). */
  readonly unassign: boolean;
  /** « Voir le résultat » (À valider). */
  readonly viewResult: boolean;
  /** « Relancer » (échec qui bloque la répartition). */
  readonly retry: boolean;
  /** « Remettre à faire » (En cours bloquée). */
  readonly reset: boolean;
  readonly edit: boolean;
  readonly remove: boolean;
  /** « Confier à un workflow… » (Backlog et À faire, #75). */
  readonly useWorkflow: boolean;
  /** « Suivre le workflow » : une exécution est connue pour cette tâche en cours (À valider : le suivi est dans le résultat). */
  readonly viewWorkflow: boolean;
}

/** Question de l'agent sur la carte (#328) : la réponse s'écrit dans le panneau de l'agent. */
export interface CardQuestion {
  readonly agentId: Id;
  readonly title: string;
  readonly text: string;
}

export interface CardView {
  /** Question qui attend une réponse ; `null` sinon. */
  readonly question: CardQuestion | null;
  readonly id: Id;
  readonly title: string;
  readonly description: string;
  readonly status: TaskStatus;
  readonly officeId: Id;
  /** Vide quand le bureau a disparu. */
  readonly officeName: string;
  readonly agent: AgentChip | null;
  /** « Groupe Développeurs », puis « Lina · Développeurs » (#416), ou « Lina » ; `null` : à personne. */
  readonly assignee: string | null;
  readonly unassignLabel: string;
  readonly line: LineView | null;
  /** Claude n'est pas connecté (#216) : la carte invite à « Se connecter à Claude ». */
  readonly needsClaudeLogin: boolean;
  /** « 10 h 12 » sur une tâche terminée. */
  readonly doneAt: string | null;
  /** Carte atténuée (Terminé). */
  readonly dimmed: boolean;
  /** Peut être glissée (Backlog et À faire : confier / retirer l'agent). */
  readonly draggable: boolean;
  readonly actions: CardActions;
  /** Décision du CEO, gardée dans le détail de la tâche. */
  readonly decision: DecisionTrace | null;
  /** Étape de workflow en cours, son agent et le tour de correction (#75) ; nul hors exécution active. */
  readonly workflow: LineView | null;
  /** Outils que la session de la tâche n'a pas chargés (#117) ; vide hors exécution. */
  readonly unavailableTools: readonly UnavailableToolView[];
  readonly ceo: { readonly action: CeoCardAction | null };
  /** Tâche créée par une routine (#122) : badge ↻, étiquette et lien vers la routine ; `null` sinon. */
  readonly routine: { readonly routineId: Id; readonly label: string } | null;
  /** « Créée par Ada » : tâche créée par un agent pendant une autre tâche (#212) ; `null` sinon. */
  readonly createdBy: string | null;
  /** « Workflow lancé par Ada » : l'exécution de la tâche a été lancée par un agent (#213) ; `null` sinon. */
  readonly startedBy: string | null;
  /** Tâches chargées créées par un agent depuis cette tâche (#212) ; vide pour toute autre. */
  readonly createdTasks: readonly CreatedTaskItem[];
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
  { status: "backlog", title: "Boîte à idées", subtitle: "Idées à préparer" },
  { status: "todo", title: "À faire", subtitle: "Confiées, en attente" },
  { status: "in_progress", title: "En cours", subtitle: "Ils y travaillent" },
  { status: "review", title: "À valider", subtitle: "Résultat prêt" },
  { status: "done", title: "Terminé", subtitle: "Validé" },
];

export { clockLabel };

/**
 * Les tâches de la vue courante (#449) : le serveur ne liste déjà plus les archivées, mais un tableau
 * resté ouvert doit les retirer lui-même à leur échéance. Même tableau rendu s'il n'y a rien à retirer.
 */
export function currentTasks(tasks: readonly TaskView[], now: number): readonly TaskView[] {
  const kept = tasks.filter((task) => archivedAt(task, now) === null);
  return kept.length === tasks.length ? tasks : kept;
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

/** Pause demandée par l'utilisateur (#423). */
const PAUSED_LINE: LineView = { tone: "warning", text: "⏸ En pause" };

const USAGE_LIMIT_LINE: LineView = {
  tone: "info",
  text: "Limite d'utilisation atteinte : reprise automatique à la remise à zéro.",
};

/** Refus bloquant : la tâche ne repartira que par « Relancer ». */
function refusalText(failure: Extract<TaskFailure, { kind: "rejected" }>): string {
  if (failure.reason === "invalid_working_directory") {
    return "Dossier du projet inaccessible : il doit se trouver dans le dossier de travail de l'ordinateur.";
  }
  if (failure.reason === "task_already_running") return "L'ordinateur exécute déjà cette tâche.";
  return refusedCommandText(failure.message);
}

function failureLine(failure: TaskFailure, agentName: string): LineView {
  switch (failure.kind) {
    case "failed":
      if (failure.reason === "usage_limit") {
        return USAGE_LIMIT_LINE;
      }
      if (failure.reason === "not_signed_in") {
        return { tone: "alert", text: "Claude n'est pas connecté sur cet ordinateur." };
      }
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
      if (!isTransientRejection(failure)) return { tone: "alert", text: refusalText(failure) };
      return failure.reason === "agent_busy"
        ? { tone: "info", text: `${agentName} est occupé(e) : nouvel essai automatique.` }
        : { tone: "info", text: "Trop d'agents au travail : nouvel essai automatique." };
    case "lost":
      return { tone: "alert", text: "La session a été perdue (ordinateur déconnecté)." };
    case "running_elsewhere":
      return { tone: "warning", text: "Tourne déjà sur l'ordinateur : en attente de sa fin." };
  }
}

/** L'état des tâches vu par la répartition (même règle que le serveur) : files d'attente et places. */
interface DispatchState {
  readonly tasks: readonly TaskView[];
  readonly occupied: readonly TaskView[];
  /** Tâches de groupe qu'un membre libre prendrait au prochain passage, places mises à part. */
  readonly startable: ReadonlySet<Id>;
}

const isAwaitingStep = (run: WorkflowRunView | undefined): boolean =>
  run !== undefined && run.status === "running" && run.awaitingDispatch;

function dispatchState(
  tasks: readonly TaskView[],
  runs: Readonly<Record<Id, WorkflowRunView>>,
  team: {
    readonly agents: readonly Agent[];
    readonly offices: readonly Office[];
    readonly groups: readonly AgentGroup[];
  },
): DispatchState {
  const seen = tasks.flatMap((task) => {
    const run = runs[task.id];
    return dispatchView(
      task,
      isAwaitingStep(run) ? "awaiting" : run?.status === "paused" ? "paused" : null,
    );
  });
  // La règle du serveur elle-même, sans limite de places : le tableau n'en invente pas une autre.
  const startable = seen.some((task) => task.groupId !== null)
    ? selectDispatchable(
        seen.map((task) => ({ ...task, attempt: null })),
        team.agents,
        team.offices,
        Infinity,
        0,
        team.groups,
      )
    : [];
  return {
    tasks: seen,
    occupied: occupiedSeats(seen),
    startable: new Set(startable.map((task) => task.id)),
  };
}

/**
 * L'agent qui tient la tâche. Une tâche de groupe à faire n'est plus tenue par un agent sorti du groupe :
 * tout le groupe peut la prendre (même règle que `taskCandidates`).
 */
function holderOf(task: TaskView, groups: readonly AgentGroup[]): Id | null {
  if (task.groupId === null || task.status !== "todo" || task.agentId === null) {
    return task.agentId;
  }
  const group = groups.find((known) => known.id === task.groupId);
  return group === undefined || group.memberIds.includes(task.agentId) ? task.agentId : null;
}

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

const seatLine = (working: number, max: number): LineView => ({
  tone: "info",
  text: `En attente d'une place (${working} ${working === 1 ? "agent" : "agents"} au travail, maximum ${max})`,
});

/**
 * Ce qui retient une tâche prête à partir, dans l'ordre : pause de l'utilisation de Claude, agent
 * occupé, plus de place. `null` : rien, elle part au prochain passage.
 */
function waitLine(
  task: TaskView,
  dispatch: DispatchState,
  /** `null` : confiée à un groupe, pas encore prise. */
  agentName: string | null,
  live: BoardLive,
): LineView | null {
  if (live.usagePaused) return USAGE_LIMIT_LINE;
  const working = dispatch.occupied.length;
  const seats =
    live.maxAgents !== undefined && working >= live.maxAgents
      ? seatLine(working, live.maxAgents)
      : null;
  // Confiée à un groupe, prise par personne : c'est un membre libre qu'elle attend, puis une place.
  if (agentName === null) {
    return dispatch.startable.has(task.id) ? seats : { tone: "info", text: WAITING_FOR_MEMBER };
  }
  // En pause (#423), la tâche rend sa place mais garde son agent.
  const agentWorking = [...dispatch.occupied, ...dispatch.tasks.filter(isPaused)].some(
    (other) => other.id !== task.id && other.agentId === task.agentId,
  );
  if (agentWorking || waitsBehind(task, dispatch.tasks)) {
    return { tone: "info", text: `Démarre dès que ${agentName} a fini` };
  }
  return seats;
}

function todoLine(
  task: TaskView,
  dispatch: DispatchState,
  agentName: string | null,
  live: BoardLive,
  office: Office | undefined,
  group: AgentGroup | undefined,
): LineView {
  // Un membre occupé ne retient pas une tâche de groupe : un autre peut la prendre.
  const anotherMayTake =
    agentName === null && task.failure?.kind === "rejected" && task.failure.reason === "agent_busy";
  if (task.failure && !anotherMayTake) return failureLine(task.failure, agentName ?? "l'agent");
  // Rien d'autre ne la débloquerait : le dire avant le projet, l'ordinateur ou les places.
  if (agentName === null && group?.memberIds.length === 0) {
    return { tone: "warning", text: EMPTY_GROUP_MESSAGE };
  }
  // Relier l'ordinateur ne suffirait pas : le projet du bureau passe avant (#138).
  if (office && dispatchWaitReason(task, office) === "waiting_for_project") {
    return { tone: "warning", text: "En attente : projet à choisir" };
  }
  if (!live.linked) return { tone: "warning", text: "En attente : ordinateur à relier" };
  return (
    waitLine(task, dispatch, agentName, live) ?? { tone: "info", text: "Démarre dans un instant" }
  );
}

const STARTING_LINE: LineView = { tone: "info", text: "Démarrage sur l'ordinateur…" };

/** Activités qu'une session démarrée peut seule avoir : les autres peuvent rester de l'étape d'avant. */
const provesSession = (activity: AgentActivity): boolean =>
  activity !== "idle" && activity !== "done" && activity !== "error";

function runningLine(task: TaskView, live: BoardLive, sessionPending: boolean): LineView {
  if (live.disconnectedTaskIds.includes(task.id)) {
    return { tone: "alert", text: "Ordinateur déconnecté" };
  }
  if (live.permissions.some((request) => request.taskId === task.id)) return WAITING_LINE;
  if (isPaused(task)) return PAUSED_LINE;
  const activity = task.agentId === null ? undefined : live.activities[task.agentId];
  const own = activity?.taskId === task.id ? activity.activity : undefined;
  // L'activité en direct peut devancer la relecture de l'exécution : elle l'emporte.
  if (sessionPending && (own === undefined || !provesSession(own))) return STARTING_LINE;
  return toActivityLine(own ?? "idle");
}

function lineFor(
  task: TaskView,
  dispatch: DispatchState,
  agentName: string | null,
  live: BoardLive,
  run: WorkflowRunView | undefined,
  office: Office | undefined,
  group: AgentGroup | undefined,
): LineView | null {
  if (task.status === "todo") return todoLine(task, dispatch, agentName, live, office, group);
  // L'agent attend une réponse (#328) : aucune session, même si l'ordinateur est déconnecté.
  if (isAwaitingAnswer(task)) return { tone: "waiting", text: "Attend votre réponse" };
  if (task.status === "in_progress") {
    // Workflow en pause ou en attente de départ : aucune session ne tourne, « Au travail… » serait faux.
    const awaiting = isAwaitingStep(run);
    if ((!awaiting && run?.status !== "paused") || live.disconnectedTaskIds.includes(task.id)) {
      return runningLine(task, live, run !== undefined && isSessionPending(run));
    }
    // Étape en attente : dire ce qui la retient ; sinon la ligne du workflow suffit (projet compris).
    const launchable =
      awaiting &&
      live.linked &&
      (office === undefined || dispatchWaitReason(task, office, true) === null);
    return launchable ? waitLine(task, dispatch, agentName, live) : null;
  }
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

/** La confirmation de « Remettre à faire » : sortie de secours, ou abandon d'une pause (#423). */
export function resetDialog(
  task: { readonly title: string; readonly groupId: Id | null; readonly pausedAt: number | null },
  agent: string,
): { readonly title: string; readonly body: string; readonly keepLabel: string } {
  const title = `Remettre « ${task.title} » à faire ?`;
  const next =
    task.groupId === null
      ? "lui sera confiée de nouveau"
      : "le premier agent libre du groupe la prendra";
  return task.pausedAt === null
    ? {
        title,
        body: `À utiliser seulement si ${agent} semble bloqué. La tâche repart dans « À faire » et ${next}. Si le travail continuait malgré tout sur l'ordinateur, elle attendra sa fin sans être lancée en double.`,
        keepLabel: "Laisser en cours",
      }
    : {
        title,
        body: `La session en pause de ${agent} est abandonnée : la tâche repart du début dans « À faire » et ${next}. Le travail déjà fait dans les fichiers est conservé.`,
        keepLabel: "Garder en pause",
      };
}

function actionsFor(
  task: TaskView,
  withCeo: boolean,
  run: WorkflowRunView | undefined,
  waitsForGroup: boolean,
): CardActions {
  const { status } = task;
  const runActive = run !== undefined && (run.status === "running" || run.status === "paused");
  return {
    // Une tâche du bureau du CEO se confie au CEO (ou se range), pas à un agent du bureau.
    assign:
      (status === "backlog" && !withCeo) ||
      (status === "todo" && waitsForGroup && !isRunningElsewhere(task)),
    // Une tâche qui tourne déjà ailleurs n'est pas retirable : le serveur refuserait.
    unassign: status === "todo" && !isRunningElsewhere(task) && !withCeo,
    viewResult: status === "review",
    retry:
      status === "todo" &&
      task.failure !== null &&
      isBlockingFailure(task.failure) &&
      !isRunningElsewhere(task),
    // Le workflow actif pilote la tâche : « Remettre à faire » serait refusé (il faut l'arrêter).
    reset: status === "in_progress" && !runActive,
    edit: status === "backlog" || status === "todo",
    // Comme « Retirer l'agent » : une tâche qui tourne ailleurs n'est pas supprimable (le serveur refuserait).
    remove: status !== "in_progress" && !isRunningElsewhere(task),
    useWorkflow:
      (status === "backlog" || status === "todo") && !withCeo && !isRunningElsewhere(task),
    viewWorkflow: runActive && status === "in_progress",
  };
}

function toCard(
  task: TaskView,
  input: {
    dispatch: DispatchState;
    offices: readonly Office[];
    agents: readonly Agent[];
    groups: readonly AgentGroup[];
    live: BoardLive;
    ceo: BoardCeoInfo;
    runs: Readonly<Record<Id, WorkflowRunView>>;
    routines: Readonly<Record<Id, RoutineLabelSource>>;
    createdIndex: ReadonlyMap<Id, CreatedTaskItem[]>;
  },
): CardView {
  const run = input.runs[task.id];
  const workflowLine =
    task.status === "in_progress" && run !== undefined
      ? runCardLine(
          run,
          input.agents,
          input.offices.find((office) => office.id === task.officeId),
          input.groups,
        )
      : null;
  const holder = holderOf(task, input.groups);
  const agent = input.agents.find((candidate) => candidate.id === holder);
  const group = input.groups.find((candidate) => candidate.id === task.groupId);
  const waitsForGroup = task.groupId !== null && holder === null;
  const withCeo = isWithCeo(task, input.ceo) && task.status !== "backlog";
  const entry = input.ceo.requests[task.id];
  // Après la décision, la carte parle de l'agent (l'ancien statut « attend le CEO » n'a plus lieu).
  const assigneeName = (id: Id) =>
    input.agents.find((candidate) => candidate.id === id)?.name ?? null;
  return {
    question:
      task.pendingQuestion && task.agentId !== null
        ? {
            agentId: task.agentId,
            title: `Question de ${agent?.name ?? "l'agent"}`,
            text: task.pendingQuestion.text,
          }
        : null,
    id: task.id,
    title: task.title,
    description: task.description,
    status: task.status,
    officeId: task.officeId,
    officeName: input.offices.find((office) => office.id === task.officeId)?.name ?? "",
    agent: agent ? toChip(agent) : null,
    assignee: assigneeLabel(task, agent ?? null, input.groups),
    unassignLabel: task.groupId === null ? "Retirer l'agent" : "Retirer le groupe",
    line: withCeo
      ? ceoEntryLine(entry)
      : lineFor(
          task,
          input.dispatch,
          waitsForGroup ? null : (agent?.name ?? "l'agent"),
          input.live,
          run,
          input.offices.find((office) => office.id === task.officeId),
          group,
        ),
    needsClaudeLogin: withCeo
      ? entry?.phase === "failed" && entry.failure === "not_signed_in"
      : task.failure?.kind === "failed" && task.failure.reason === "not_signed_in",
    // Étape mise en pause par l'utilisateur (#423) : le workflow l'attend.
    workflow:
      workflowLine && isPaused(task) && run?.status === "running"
        ? { tone: "alert", text: `${workflowLine.text} · en pause` }
        : workflowLine,
    unavailableTools:
      task.status === "in_progress" ? (input.live.unavailableTools?.[task.id] ?? []) : [],
    doneAt: task.status === "done" ? clockLabel(task.updatedAt) : null,
    dimmed: task.status === "done",
    draggable:
      !isWithCeo(task, input.ceo) &&
      (task.status === "backlog" || (task.status === "todo" && !isRunningElsewhere(task))),
    actions: actionsFor(task, isWithCeo(task, input.ceo), run, waitsForGroup),
    // La trace n'a de sens que tant que la tâche est chez l'agent désigné (pas après réaffectation).
    decision:
      task.ceoDecision && task.ceoDecision.agentId === task.agentId
        ? decisionTrace(task.ceoDecision, assigneeName(task.ceoDecision.agentId))
        : null,
    ceo: { action: ceoActionFor(task, input.ceo, entry) },
    routine: task.routine
      ? {
          routineId: task.routine.routineId,
          label: routineCardLabel(task.routine, input.routines[task.routine.routineId]),
        }
      : null,
    createdBy: createdByLabel(task, input.agents),
    startedBy: runStartedByLabel(run, input.agents),
    createdTasks: createdTasksFrom(input.createdIndex, task),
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
  /** Les groupes d'agents (#416) ; absent : aucun n'est connu. */
  groups?: readonly AgentGroup[];
  officeFilter: Id | null;
  live: BoardLive;
  /** Le CEO et ses décisions (#88) ; absent : aucune tâche n'est traitée comme celle du CEO. */
  ceo?: BoardCeoInfo;
  /** Les exécutions de workflow connues, par tâche (#75). */
  runs?: Readonly<Record<Id, WorkflowRunView>>;
  /** Les routines connues, par identifiant : de quoi écrire « Routine · chaque lundi à 8:00 » (#122). */
  routines?: Readonly<Record<Id, RoutineLabelSource>>;
}): BoardView {
  const { tasks, offices, officeFilter } = input;
  const groups = input.groups ?? [];
  const ceo = input.ceo ?? NO_CEO;
  const runs = input.runs ?? NO_RUNS;
  const routines = input.routines ?? NO_ROUTINES;
  const createdIndex = indexCreatedTasks(tasks);
  // Les cartes se lisent sur toutes les tâches : files d'attente et places ne dépendent pas du filtre.
  const dispatch = dispatchState(tasks, runs, { agents: input.agents, offices, groups });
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
      const cards = shown
        .filter((task) => task.status === status)
        .sort(order(status))
        .map((task) =>
          toCard(task, { ...input, groups, dispatch, ceo, runs, routines, createdIndex }),
        );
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
  "Une carte ne se déplace que de la boîte à idées vers « À faire » (pour la confier) ou en sens inverse. Le reste suit le travail des agents.";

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
