"use client";

import {
  useEffect,
  useId,
  useMemo,
  useReducer,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
} from "react";
import type { Id, TaskStatus } from "@open-space/shared/domain";
import { BUTTON, chipClass } from "@/shared/ui/button";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { useViewportWidth } from "@/shared/ui/use-viewport-width";
import type { OrganisationStatus, TasksStatus } from "../application/organisation-session";
import type { TaskChangeFailure } from "../application/task-commands-from-browser";
import type { Agent } from "../domain/agent";
import type { AgentGroup } from "../domain/agent-group";
import type { Office } from "../domain/office";
import type { Result } from "../domain/result";
import type { Roster } from "../domain/roster";
import type { TaskView } from "../domain/task";
import { UNAVAILABLE_DETAIL, UNAVAILABLE_TITLE } from "./organisation-view";
import { assignedMessage, groupChoices } from "./agent-groups-view";
import { CeoDialog } from "./ceo-dialog";
import { ceoAnnouncement, findCeo } from "./ceo-view";
import { TaskAssignPanel } from "./task-assign-panel";
import { agentChoices, assignPrompt, moveChoice } from "./task-assign-view";
import type { BoardActions, BoardCeo, BoardRoutines, BoardWorkflows } from "./task-board-actions";
import {
  isNewFocusRequest,
  neighborCard,
  planCardFocus,
  planTaskFocus,
  readyToFocus,
  type FocusRequest,
  type PendingFocus,
} from "./task-board-focus";
import {
  describeTaskFailure,
  initialOverlay,
  overlayReducer,
  reconcileOverlay,
  reviewOutcomeMessage,
  type Anchor,
  type OverlayAction,
} from "./task-board-state";
import {
  boardAvailability,
  boardLayout,
  currentTasks,
  dropDecision,
  reconcileOfficeFilter,
  taskBoardView,
  TASKS_TRUNCATED_NOTICE,
  TASKS_UNAVAILABLE_DETAIL,
  TASKS_UNAVAILABLE_TITLE,
  type BoardLive,
  type CardActions,
  type CardView,
  type ColumnView,
} from "./task-board-view";
import { TaskCard } from "./task-card";
import { TaskColumn } from "./task-column";
import { TaskConfirmDialog } from "./task-confirm-dialog";
import { TaskFormDialog, type TaskFormSubmission } from "./task-form-dialog";
import { defaultOfficeId, scheduledMessage, taskResultView } from "./task-form-view";
import { routinesButton, taskRoutineLink } from "./routine-list-view";
import { createdTasksView, runStartedByLabel, taskOriginView } from "./agent-origin-view";
import { TaskMenu } from "./task-menu";
import { menuItems, type MenuKey } from "./task-menu-view";
import { TaskResultDialog } from "./task-result-dialog";
import { StartedByNote } from "./agent-origin";
import { WorkflowHistory } from "./workflow-history";
import { WorkflowLaunchDialog } from "./workflow-launch-dialog";
import { workflowFailureMessage } from "./workflow-launch-view";
import { WorkflowRunDialog } from "./workflow-run-dialog";
import { resultRun, reviewLabels, runHistory } from "./workflow-run-view";
import type { Workflow } from "../domain/workflow";

/** Durée d'affichage de la confirmation d'une action (ms). */
const INFO_MS = 6000;

const NO_ACTIONS: CardActions = {
  assign: false,
  unassign: false,
  viewResult: false,
  retry: false,
  reset: false,
  edit: false,
  remove: false,
  useWorkflow: false,
  viewWorkflow: false,
};

/** Fréquence de relecture de l'heure : une tâche archivée disparaît bien moins d'une minute après (#449). */
const ARCHIVE_CHECK_MS = 30_000;

const toAnchor = (element: HTMLElement): Anchor => {
  const rect = element.getBoundingClientRect();
  return { left: rect.left, top: rect.top, bottom: rect.bottom };
};

/**
 * Tableau des tâches : Backlog, À faire, En cours, À valider, Terminé, avec le nombre de tâches par colonne,
 * un filtre par bureau, la création, « Confier à… » (ou glisser une carte du Backlog vers À faire),
 * le résultat à valider et les autres actions (modifier, supprimer, remettre à faire). Sous 820 px les
 * colonnes deviennent des onglets. Les données et les actions viennent de la composition (`src/app`).
 */
export function TaskBoard({
  status: organisationStatus,
  tasksStatus,
  tasksTruncated,
  tasks: loadedTasks,
  offices,
  agentsByOffice,
  groups,
  groupsStatus,
  live,
  focusedOfficeId,
  actions,
  ceo,
  workflows,
  routines,
  focusRequest = null,
  onOpenShop,
  onAnswerQuestion,
  onReload,
}: {
  status: OrganisationStatus;
  tasksStatus: TasksStatus;
  tasksTruncated: boolean;
  tasks: readonly TaskView[];
  offices: readonly Office[];
  agentsByOffice: Roster;
  /** Groupes d'agents (#416), et s'ils ont pu être lus. */
  groups: readonly AgentGroup[];
  groupsStatus: TasksStatus;
  live: BoardLive;
  focusedOfficeId: Id | null;
  actions: BoardActions;
  /** La répartition par le CEO (#88). */
  ceo: BoardCeo;
  /** Le suivi des workflows (#75) : exécutions connues, lancement, relance, arrêt. */
  workflows: BoardWorkflows;
  /** Les routines (#122) : bouton « ↻ Routines », badge des cartes, « Quand ? » de la nouvelle tâche. */
  routines: BoardRoutines;
  /** Tâche à viser à l'ouverture (« Voir la tâche » de la discussion avec le CEO) : sa carte reçoit le focus. */
  focusRequest?: FocusRequest | null;
  /** Ouvre la Boutique (suggestion d'embauche du CEO). */
  onOpenShop: () => void;
  /** « Répondre » : ouvre le panneau de l'agent qui pose la question (#260). */
  onAnswerQuestion: (agentId: Id) => void;
  onReload: () => void;
}) {
  const uid = useId();
  // Les tâches se lisent à part : leur panne seule rend le tableau indisponible, pas l'Organisation.
  const status = boardAvailability(organisationStatus, tasksStatus);
  const tasksOnly = organisationStatus === "ready" && tasksStatus === "unavailable";
  const viewportWidth = useViewportWidth();
  const layout = boardLayout(viewportWidth);
  const agents = useMemo<Agent[]>(() => Object.values(agentsByOffice).flat(), [agentsByOffice]);

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), ARCHIVE_CHECK_MS);
    return () => clearInterval(timer);
  }, []);
  const tasks = useMemo(() => currentTasks(loadedTasks, now), [loadedTasks, now]);

  const [rawFilter, setFilter] = useState<Id | null>(null);
  const officeFilter = reconcileOfficeFilter(rawFilter, offices);
  const [tab, setTab] = useState<TaskStatus>("backlog");
  const [rawOverlay, dispatch] = useReducer(overlayReducer, initialOverlay);
  const overlay = reconcileOverlay(rawOverlay, tasks);
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  // Refus d'une action de carte (retirer l'agent, relancer, dépôt refusé…) : annoncé en haut du tableau.
  const [notice, setNotice] = useState<string | null>(null);
  // Confirmation de ce qui vient d'être fait (annoncée, jamais bloquante).
  const [info, setInfo] = useState<string | null>(null);
  const [dragging, setDragging] = useState<{ id: Id; status: TaskStatus } | null>(null);
  const [dropTarget, setDropTarget] = useState<TaskStatus | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<string | null>(null);
  // Focus promis à une carte après une action (le bouton cliqué est désactivé pendant l'appel).
  const pendingFocus = useRef<PendingFocus | null>(null);

  const ceoRef = useMemo(() => findCeo(agents, offices), [agents, offices]);
  const ceoInfo = useMemo(
    () => ({
      officeId: ceoRef?.officeId ?? null,
      agentId: ceoRef?.agentId ?? null,
      requests: ceo.requests,
    }),
    [ceoRef, ceo.requests],
  );
  const view = useMemo(
    () =>
      taskBoardView({
        tasks,
        offices,
        agents,
        groups,
        officeFilter,
        live,
        ceo: ceoInfo,
        runs: workflows.runs,
        routines: routines.byId,
      }),
    [tasks, offices, agents, groups, officeFilter, live, ceoInfo, workflows.runs, routines.byId],
  );
  const cards = view.columns.flatMap((column) => column.cards);

  // « Voir la tâche » : la carte visée reçoit le focus dès que la tâche est connue (elles peuvent arriver
  // après l'ouverture), une seule fois par tâche visée ; en onglets, on bascule d'abord sur son onglet.
  const targetPlan =
    focusRequest === null
      ? null
      : planTaskFocus({ taskId: focusRequest.taskId, tasks, layout, currentTab: tab });
  const [tabbedFor, setTabbedFor] = useState<FocusRequest | null>(null);
  if (focusRequest && targetPlan && tabbedFor !== focusRequest) {
    setTabbedFor(focusRequest);
    if (targetPlan.tab !== null) setTab(targetPlan.tab);
  }
  const promisedFor = useRef<FocusRequest | null>(null);
  useEffect(() => {
    if (targetPlan === null || focusRequest === null) return;
    if (!isNewFocusRequest(promisedFor.current, focusRequest)) return;
    promisedFor.current = focusRequest;
    pendingFocus.current = { ...targetPlan, tab: null };
  });

  // Le focus ne reste jamais perdu : à la fermeture d'une fenêtre ou d'un panneau, il retourne à ce qui l'a
  // ouvert, ou à défaut à la carte, ou au bouton « Nouvelle tâche » (la carte a pu changer de colonne).
  const wasOpen = useRef(false);
  useEffect(() => {
    if (rawOverlay !== overlay) dispatch({ type: "close" });
    const open = overlay.kind !== "none";
    // Focus en attente : consommé quand la carte est à sa place (colonne ou onglet affiché).
    let focusHandled = false;
    const pending = pendingFocus.current;
    if (pending) {
      const state = readyToFocus(pending, cards);
      if (state === "drop") pendingFocus.current = null;
      else {
        const element = root.current?.querySelector<HTMLElement>(
          `[data-card="${CSS.escape(pending.cardId)}"]`,
        );
        if (state === "focus" && element) {
          element.focus();
          pendingFocus.current = null;
        }
        focusHandled = true;
      }
    }
    if (!focusHandled && wasOpen.current && !open) {
      const active = document.activeElement;
      if (!active || active === document.body || active === root.current?.closest("dialog")) {
        const key = trigger.current ?? "";
        const cardId = key.split(":")[1];
        const target =
          root.current?.querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(key)}"]`) ??
          (cardId
            ? root.current?.querySelector<HTMLElement>(`[data-card="${CSS.escape(cardId)}"]`)
            : null) ??
          root.current?.querySelector<HTMLElement>('[data-focus-key="new"]');
        target?.focus();
      }
    }
    wasOpen.current = open;
  });

  // Une carte qui a le focus peut disparaître sans action de l'utilisateur (archivage, #449) : on
  // retient la dernière carte visée, et le focus passe à sa voisine, sinon à « Nouvelle tâche ».
  const focusedCard = useRef<Id | null>(null);
  useEffect(() => {
    const track = ({ target }: Event) => {
      const card = target instanceof Element ? target.closest("[data-card]") : null;
      focusedCard.current = card?.getAttribute("data-card") ?? null;
    };
    document.addEventListener("focusin", track);
    document.addEventListener("pointerdown", track, true);
    return () => {
      document.removeEventListener("focusin", track);
      document.removeEventListener("pointerdown", track, true);
    };
  }, []);
  const shownCards = useRef<readonly CardView[]>([]);
  useEffect(() => {
    const before = shownCards.current;
    shownCards.current = cards;
    const lost = before.find((card) => card.id === focusedCard.current);
    if (!lost || cards.some((card) => card.id === lost.id)) return;
    focusedCard.current = null;
    const active = document.activeElement;
    if (active && active !== document.body && active !== root.current?.closest("dialog")) return;
    const next = neighborCard(
      before.filter((card) => card.status === lost.status).map((card) => card.id),
      lost.id,
      cards.map((card) => card.id),
    );
    const selector = next === null ? '[data-focus-key="new"]' : `[data-card="${CSS.escape(next)}"]`;
    root.current?.querySelector<HTMLElement>(selector)?.focus();
  });

  // Décisions du CEO : une tâche confiée est annoncée puis oubliée ; une réponse (proposition,
  // embauche, échec) est annoncée quand sa fenêtre n'est pas ouverte.
  const latest = useRef({ overlay, agents });
  useEffect(() => {
    latest.current = { overlay, agents };
  });
  const { onOutcome, dismiss: dismissCeoRequest } = ceo;
  useEffect(
    () =>
      onOutcome((outcome) => {
        const { entry } = outcome;
        const current = latest.current.overlay;
        const showing = current.kind === "ceo" && current.taskId === entry.taskId;
        if (outcome.type === "assigned") {
          const who =
            latest.current.agents.find((agent) => agent.id === outcome.entry.agentId)?.name ??
            "l'agent";
          setInfo(
            `« ${entry.brief.title} » est confiée à ${who}${outcome.entry.auto ? " par le CEO" : ""}.`,
          );
          dismissCeoRequest(entry.taskId);
          if (showing) dispatch({ type: "close" });
        } else if (!showing) {
          const message = ceoAnnouncement(outcome.entry);
          if (message) setInfo(message);
        }
      }),
    [onOutcome, dismissCeoRequest],
  );

  // Le résultat d'une tâche à valider montre les étapes du workflow qui l'a produit : on lit son exécution.
  const { load: loadRun } = workflows;
  const resultTaskId = overlay.kind === "result" ? overlay.taskId : null;
  useEffect(() => {
    if (resultTaskId !== null) void loadRun(resultTaskId);
  }, [resultTaskId, loadRun]);

  // La confirmation s'efface seule : elle a été annoncée, elle n'a pas à rester.
  useEffect(() => {
    if (info === null) return;
    const timer = setTimeout(() => setInfo(null), INFO_MS);
    return () => clearTimeout(timer);
  }, [info]);

  const show = (action: OverlayAction, key: string) => {
    trigger.current = key;
    setDialogError(null);
    setNotice(null);
    dispatch(action);
  };
  const close = () => dispatch({ type: "close" });

  /** Promet le focus à la carte une fois l'action finie ; en onglets, suit la carte dans sa nouvelle colonne. */
  const followCard = (cardId: Id, destination: TaskStatus | null) => {
    const plan = planCardFocus({ cardId, layout, currentTab: tab, destination });
    pendingFocus.current = plan;
    if (plan.tab !== null) setTab(plan.tab);
  };

  /** « Voir la tâche source » : ferme le détail et rend le focus à la carte de la source (sa colonne). */
  const openSource = (taskId: Id) => {
    const source = tasks.find((candidate) => candidate.id === taskId);
    close();
    if (source) followCard(source.id, source.status);
  };

  const canCreate = status === "ready" && offices.length > 0;
  const startCreation = (key: string) =>
    show(
      { type: "create", officeId: defaultOfficeId(offices, officeFilter, focusedOfficeId) },
      key,
    );

  /** Lance une écriture : un seul appel à la fois ; le résultat revient tel quel (message de l'API). */
  const run = async <T,>(
    call: Promise<Result<T, TaskChangeFailure>>,
  ): Promise<{ ok: true; value: T } | { ok: false; message: string }> => {
    pendingFocus.current = null;
    setBusy(true);
    setNotice(null);
    setInfo(null);
    try {
      const result = await call;
      return result.ok
        ? { ok: true, value: result.value }
        : { ok: false, message: describeTaskFailure(result.error) };
    } finally {
      setBusy(false);
    }
  };

  const agentName = (id: Id | null) => agents.find((agent) => agent.id === id)?.name ?? "l'agent";
  const taskById = (id: Id) => tasks.find((task) => task.id === id);

  const groupName = (id: Id) => groups.find((group) => group.id === id)?.name ?? "choisi";

  const assign = async (taskId: Id, to: { agentId: Id } | { groupId: Id }) => {
    const done = await run(
      "agentId" in to
        ? actions.assignTask(taskId, to.agentId)
        : actions.assignTaskToGroup(taskId, to.groupId),
    );
    close();
    followCard(taskId, done.ok ? done.value.status : null);
    if (!done.ok) return setNotice(done.message);
    setInfo(
      assignedMessage(
        done.value.title,
        "agentId" in to ? { agent: agentName(to.agentId) } : { group: groupName(to.groupId) },
      ),
    );
  };

  const unassign = async (taskId: Id) => {
    const done = await run(actions.unassignTask(taskId));
    followCard(taskId, done.ok ? done.value.status : null);
    if (done.ok) setInfo(`« ${done.value.title} » est retournée dans la boîte à idées.`);
    else setNotice(done.message);
  };

  const retry = async (taskId: Id) => {
    const done = await run(actions.changeTaskStatus(taskId, { action: "retry" }));
    followCard(taskId, done.ok ? done.value.status : null);
    if (done.ok) setInfo(`« ${done.value.title} » va être relancée.`);
    else setNotice(done.message);
  };

  /** Confie la tâche à un workflow : le serveur la passe « En cours » chez l'agent de la première étape. */
  const launchWorkflow = async (taskId: Id, workflow: Workflow) => {
    const task = taskById(taskId);
    pendingFocus.current = null;
    setBusy(true);
    setDialogError(null);
    const result = await workflows.launch(taskId, workflow.id);
    setBusy(false);
    if (!result.ok) return setDialogError(workflowFailureMessage(result.error, workflow.steps));
    close();
    followCard(taskId, "in_progress");
    setInfo(`« ${task?.title ?? "La tâche"} » est confiée au workflow « ${workflow.name} ».`);
  };

  /** « Relancer l'étape » ou « Arrêter le workflow » ; un arrêt envoie la tâche « À valider ». */
  const driveWorkflow = async (what: "retry" | "stop", taskId: Id) => {
    const steps = workflows.runs[taskId]?.steps ?? [];
    setBusy(true);
    setDialogError(null);
    const result = await workflows[what](taskId);
    setBusy(false);
    if (!result.ok) return setDialogError(workflowFailureMessage(result.error, steps));
    if (what === "stop") {
      close();
      followCard(taskId, "review");
      setInfo("Le workflow est arrêté : le résultat est à valider.");
    } else setInfo("L'étape est relancée.");
  };

  /** Confie une tâche au CEO : elle lui est attribuée si besoin, puis il décide (une demande à la fois). */
  const askCeo = async (taskId: Id) => {
    const task = taskById(taskId);
    if (!task || !ceoRef) return;
    if (task.agentId !== ceoRef.agentId) {
      const done = await run(actions.assignTask(task.id, ceoRef.agentId));
      if (!done.ok) return setNotice(done.message);
    }
    ceo.request({ id: task.id, title: task.title, description: task.description });
    show({ type: "ceo", taskId: task.id }, `ceo:${task.id}`);
  };

  const submitForm = async (submission: TaskFormSubmission) => {
    // « À une date » ou « Régulièrement » : une routine, qui crée la tâche à l'heure prévue.
    if (submission.schedule) {
      pendingFocus.current = null;
      setBusy(true);
      setNotice(null);
      setInfo(null);
      const created = await routines
        .create({
          ...submission.schedule,
          title: submission.title,
          description: submission.description,
          officeId: submission.officeId,
          assignee: submission.ceo ? "ceo" : "agent",
          agentId: submission.agentId ?? "",
        })
        .finally(() => setBusy(false));
      if (!created.ok) return setDialogError(created.error);
      close();
      return setInfo(scheduledMessage(created.value.title, created.value.summary));
    }
    if (submission.ceo && ceoRef) {
      const created = await run(
        actions.createTask({
          officeId: ceoRef.officeId,
          title: submission.title,
          description: submission.description,
          agentId: ceoRef.agentId,
        }),
      );
      if (!created.ok) return setDialogError(created.message);
      const { id, title, description } = created.value;
      ceo.request({ id, title, description });
      return show({ type: "ceo", taskId: id }, "new");
    }
    const editing = overlay.kind === "edit" ? overlay : null;
    const done = editing
      ? await run(
          actions.updateTask(editing.taskId, {
            title: submission.title,
            description: submission.description,
          }),
        )
      : await run(
          actions.createTask({
            officeId: submission.officeId,
            title: submission.title,
            description: submission.description,
            ...(submission.agentId === undefined ? {} : { agentId: submission.agentId }),
            ...(submission.groupId === undefined ? {} : { groupId: submission.groupId }),
          }),
        );
    if (!done.ok) return setDialogError(done.message);
    close();
    setInfo(
      editing
        ? `« ${done.value.title} » est enregistrée.`
        : submission.groupId !== undefined
          ? assignedMessage(done.value.title, { group: groupName(submission.groupId) })
          : submission.agentId === undefined
            ? `« ${done.value.title} » est dans la boîte à idées.`
            : assignedMessage(done.value.title, { agent: agentName(submission.agentId) }),
    );
  };

  const finishReview = async (
    taskId: Id,
    change: { action: "approve" } | { action: "rework"; feedback: string },
  ) => {
    const done = await run(actions.changeTaskStatus(taskId, change));
    if (!done.ok) return setDialogError(done.message);
    close();
    followCard(taskId, done.value.status);
    setInfo(reviewOutcomeMessage(change.action, done.value, agentName(done.value.agentId)));
  };

  const confirm = async (what: "delete" | "reset", taskId: Id) => {
    const done =
      what === "delete"
        ? await run(actions.deleteTask(taskId))
        : await run(actions.changeTaskStatus(taskId, { action: "reset" }));
    if (!done.ok) return setDialogError(done.message);
    close();
    if (what === "reset") followCard(taskId, "todo");
    setInfo(what === "delete" ? "La tâche est supprimée." : "La tâche est remise à faire.");
  };

  const pickFromMenu = (key: MenuKey, taskId: Id) => {
    const anchorKey = `menu:${taskId}`;
    if (key === "edit") show({ type: "edit", taskId }, anchorKey);
    else show({ type: "confirm", what: key === "remove" ? "delete" : "reset", taskId }, anchorKey);
  };

  // --- Glisser-déposer (souris) : le clavier passe par « Confier à… » ---------------------------------
  const onCardDragStart = (card: CardView) => (event: DragEvent<HTMLElement>) => {
    event.dataTransfer.setData("text/plain", card.id);
    event.dataTransfer.effectAllowed = "move";
    setNotice(null);
    setDragging({ id: card.id, status: card.status });
  };
  const endDrag = () => {
    setDragging(null);
    setDropTarget(null);
  };
  const onColumnDragOver = (target: TaskStatus) => (event: DragEvent<HTMLElement>) => {
    if (!dragging) return;
    event.preventDefault();
    const accepted = ["choose-agent", "unassign"].includes(
      dropDecision(dragging.status, target).kind,
    );
    // Le dépôt reste possible partout : sur une colonne refusée, le tableau explique pourquoi.
    event.dataTransfer.dropEffect = "move";
    if (dropTarget !== (accepted ? target : null)) setDropTarget(accepted ? target : null);
  };
  const onColumnDragLeave = (event: DragEvent<HTMLElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropTarget(null);
  };
  const onColumnDrop = (target: TaskStatus) => (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    const source = dragging;
    endDrag();
    if (!source) return;
    const decision = dropDecision(source.status, target);
    if (decision.kind === "choose-agent") {
      const point = { left: event.clientX, top: event.clientY, bottom: event.clientY };
      show(
        { type: "assign", taskId: source.id, from: "drop", anchor: point },
        `assign:${source.id}`,
      );
    } else if (decision.kind === "unassign") void unassign(source.id);
    else if (decision.kind === "refused") setNotice(decision.message);
  };

  // --- Rendu ---------------------------------------------------------------------------------------
  const renderCard = (card: CardView) => (
    <TaskCard
      key={card.id}
      card={card}
      dragging={dragging?.id === card.id}
      busy={busy}
      onDragStart={onCardDragStart(card)}
      onDragEnd={endDrag}
      onAssign={(button) =>
        show(
          { type: "assign", taskId: card.id, from: "button", anchor: toAnchor(button) },
          `assign:${card.id}`,
        )
      }
      onUnassign={() => void unassign(card.id)}
      onRetry={() => void retry(card.id)}
      onViewResult={() => show({ type: "result", taskId: card.id }, `result:${card.id}`)}
      onUseWorkflow={() =>
        show({ type: "workflow-launch", taskId: card.id }, `workflow-launch:${card.id}`)
      }
      onViewWorkflow={() =>
        show({ type: "workflow-run", taskId: card.id }, `workflow-run:${card.id}`)
      }
      onOpenRoutine={(routineId) => routines.open(routineId)}
      onAnswerQuestion={onAnswerQuestion}
      onCeo={() =>
        card.ceo.action?.kind === "open"
          ? show({ type: "ceo", taskId: card.id }, `ceo:${card.id}`)
          : void askCeo(card.id)
      }
      onOpenMenu={(button) =>
        show({ type: "menu", taskId: card.id, anchor: toAnchor(button) }, `menu:${card.id}`)
      }
    />
  );

  const renderColumn = (column: ColumnView) => (
    <TaskColumn
      key={column.status}
      status={column.status}
      title={column.title}
      subtitle={column.subtitle}
      count={column.count}
      label={column.label}
      highlight={dropTarget === column.status}
      onDragOver={onColumnDragOver(column.status)}
      onDragLeave={onColumnDragLeave}
      onDrop={onColumnDrop(column.status)}
      footer={
        column.status === "backlog" ? (
          <button
            type="button"
            data-focus-key="idea"
            disabled={!canCreate}
            onClick={() => startCreation("idea")}
            className={BUTTON.secondary}
          >
            + Noter une idée
          </button>
        ) : null
      }
    >
      {column.cards.map(renderCard)}
    </TaskColumn>
  );

  const newTaskButton = (
    <button
      type="button"
      data-focus-key="new"
      disabled={!canCreate}
      onClick={() => startCreation("new")}
      className={`${BUTTON.primary} shrink-0 max-[819px]:w-full`}
    >
      + Nouvelle tâche
    </button>
  );

  const routinesLabel = routinesButton(routines.count);
  const routinesToolbarButton = (
    <button
      type="button"
      aria-label={routinesLabel.label}
      onClick={() => routines.open(null)}
      className={`${BUTTON.secondary} shrink-0 max-[819px]:flex-1`}
    >
      {routinesLabel.text}
    </button>
  );

  const selectedColumn = view.columns.find((column) => column.status === tab) ?? view.columns[0]!;
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const onTabKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = view.columns.findIndex((column) => column.status === tab);
    const next = moveChoice({ index, count: view.columns.length, key: event.key });
    if (next === null || event.key === "ArrowDown" || event.key === "ArrowUp") return;
    event.preventDefault();
    setTab(view.columns[next]!.status);
    tabRefs.current[next]?.focus();
  };

  const overlayTask =
    overlay.kind === "none" || overlay.kind === "create" ? null : taskById(overlay.taskId);
  const overlayCard = cards.find((card) => card.id === overlayTask?.id);
  const overlayAgent = overlayTask?.agentId
    ? (agents.find((agent) => agent.id === overlayTask.agentId) ?? null)
    : null;
  const overlayRun = overlayTask ? (workflows.runs[overlayTask.id] ?? null) : null;
  // Le résultat ne montre que l'exécution qui l'a produit, jamais une ancienne.
  const resultOf = resultRun(overlayRun ?? undefined);
  const startedBy = resultOf ? runStartedByLabel(resultOf, agents) : null;
  const groupsUnavailable = groupsStatus === "unavailable";
  const groupsFor = (officeId: Id, groupId: Id | null = null) =>
    groupChoices({ task: { officeId, groupId }, groups, tasks });
  const choicesFor = (officeId: Id) =>
    agentChoices({
      task: { id: "", officeId, agentId: null },
      agents,
      tasks,
      permissions: live.permissions,
    });

  return (
    <div ref={root} className="flex min-h-0 flex-1 flex-col gap-3">
      {status === "loading" && (
        <p role="status" className="text-sm text-muted">
          Chargement des tâches…
        </p>
      )}
      {status === "unavailable" && (
        <div role="status" className="text-sm">
          <p className="font-medium text-warning">
            {tasksOnly ? TASKS_UNAVAILABLE_TITLE : UNAVAILABLE_TITLE}
          </p>
          <p className="mt-1 text-xs text-muted">
            {tasksOnly ? TASKS_UNAVAILABLE_DETAIL : UNAVAILABLE_DETAIL}
          </p>
          <button
            type="button"
            onClick={onReload}
            className={`mt-2 min-h-11 rounded-xl border border-line-strong px-4 py-2 text-sm font-bold hover:bg-surface2 ${FOCUS_RING}`}
          >
            Réessayer
          </button>
        </div>
      )}
      {status === "ready" && tasksTruncated && (
        <p role="status" className="rounded-xl bg-warning/10 px-3 py-2 text-sm text-warning">
          {TASKS_TRUNCATED_NOTICE}
        </p>
      )}
      {status === "ready" && offices.length === 0 && (
        <p className="rounded-xl bg-warning/10 px-3 py-2 text-sm text-warning">
          Aucun bureau pour le moment : ouvrez-en un depuis « Bureaux » avant de noter une tâche.
        </p>
      )}

      {status === "ready" && (
        <>
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2">
            {view.filters.length > 0 ? (
              <div
                role="group"
                aria-label="Filtrer par bureau"
                className="-mx-1 flex min-w-0 gap-2 overflow-x-auto px-1 py-0.5"
              >
                {view.filters.map((chip) => (
                  <button
                    key={chip.officeId ?? "all"}
                    type="button"
                    aria-pressed={chip.pressed}
                    onClick={() => setFilter(chip.officeId)}
                    className={chipClass(chip.pressed)}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            ) : (
              <span />
            )}
            <div className="flex flex-wrap items-center gap-2 max-[819px]:w-full max-[819px]:justify-end">
              {routinesToolbarButton}
              {layout === "columns" && newTaskButton}
            </div>
          </div>

          {/* Une région vocale toujours montée : l'annonce n'est lue que si elle existe déjà au changement. */}
          <p role="status" className={info ? "text-sm font-medium text-success" : "sr-only"}>
            {info}
          </p>
          {notice && (
            <p
              role="alert"
              className="flex items-start justify-between gap-2 rounded-xl bg-danger/10 px-3 py-2 text-sm font-medium text-danger"
            >
              <span>{notice}</span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                className={`-my-1 min-h-11 shrink-0 rounded-xl px-2 text-xs font-bold underline ${FOCUS_RING}`}
              >
                Fermer ce message
              </button>
            </p>
          )}

          {layout === "columns" ? (
            <div className="flex min-h-0 flex-1 gap-2.5">{view.columns.map(renderColumn)}</div>
          ) : (
            <>
              <div
                role="tablist"
                aria-label="Colonnes du tableau"
                onKeyDown={onTabKeyDown}
                className="-mx-1 flex shrink-0 gap-2 overflow-x-auto px-1 pb-1"
              >
                {view.columns.map((column, index) => {
                  const selected = column.status === tab;
                  return (
                    <button
                      key={column.status}
                      ref={(element) => {
                        tabRefs.current[index] = element;
                      }}
                      type="button"
                      role="tab"
                      id={`${uid}-tab-${column.status}`}
                      aria-selected={selected}
                      aria-controls={`${uid}-panel`}
                      tabIndex={selected ? 0 : -1}
                      onClick={() => setTab(column.status)}
                      className={chipClass(selected)}
                    >
                      {column.title}{" "}
                      <span className={selected ? "text-night" : "text-muted"}>{column.count}</span>
                    </button>
                  );
                })}
              </div>
              <div
                role="tabpanel"
                id={`${uid}-panel`}
                aria-labelledby={`${uid}-tab-${tab}`}
                className="flex min-h-0 flex-1 flex-col overflow-y-auto"
              >
                {renderColumn(selectedColumn)}
              </div>
              <div className="shrink-0 border-t border-line pt-3">{newTaskButton}</div>
            </>
          )}
        </>
      )}

      {overlay.kind === "menu" && overlayTask && (
        <TaskMenu
          anchor={overlay.anchor}
          title={overlayTask.title}
          items={menuItems(overlayCard?.actions ?? NO_ACTIONS)}
          onPick={(key) => pickFromMenu(key, overlayTask.id)}
          onClose={close}
        />
      )}

      {overlay.kind === "assign" && overlayTask && (
        <TaskAssignPanel
          anchor={overlay.anchor}
          prompt={assignPrompt(
            offices.find((office) => office.id === overlayTask.officeId) ?? null,
            agentChoices({ task: overlayTask, agents, tasks, permissions: live.permissions })
              .length,
          )}
          choices={agentChoices({
            task: overlayTask,
            agents,
            tasks,
            permissions: live.permissions,
          })}
          groups={groupsFor(overlayTask.officeId, overlayTask.groupId)}
          groupsUnavailable={groupsUnavailable}
          fromDrop={overlay.from === "drop"}
          pending={busy}
          onChoose={(agentId) => void assign(overlayTask.id, { agentId })}
          onChooseGroup={(groupId) => void assign(overlayTask.id, { groupId })}
          onClose={close}
        />
      )}

      {overlay.kind === "workflow-launch" && overlayTask && (
        <WorkflowLaunchDialog
          task={{ id: overlayTask.id, title: overlayTask.title }}
          tasks={[]}
          workflowId={null}
          loadCatalogue={workflows.loadCatalogue}
          pending={busy}
          error={dialogError}
          onLaunch={(taskId, workflow) => void launchWorkflow(taskId, workflow)}
          onClose={close}
        />
      )}

      {overlay.kind === "workflow-run" && overlayTask && overlayRun && (
        <WorkflowRunDialog
          title={overlayTask.title}
          run={overlayRun}
          startedBy={runStartedByLabel(overlayRun, agents)}
          agents={agents}
          groups={groupsStatus === "ready" ? groups : null}
          office={offices.find((office) => office.id === overlayTask.officeId)}
          pending={busy}
          error={dialogError}
          onRetry={() => driveWorkflow("retry", overlayTask.id)}
          onStop={() => void driveWorkflow("stop", overlayTask.id)}
          onClose={close}
        />
      )}

      {overlay.kind === "create" && (
        <TaskFormDialog
          mode="create"
          offices={offices}
          initial={{ title: "", description: "", officeId: overlay.officeId }}
          choicesFor={choicesFor}
          groupsFor={groupsFor}
          groupsUnavailable={groupsUnavailable}
          routines={{ timeZone: routines.timeZone }}
          ceo={
            ceoRef
              ? {
                  autoAssign: ceo.autoAssign,
                  onAutoAssignChange: (enabled) => void ceo.setAutoAssign(enabled),
                }
              : null
          }
          pending={busy}
          error={dialogError}
          onSubmit={(submission) => void submitForm(submission)}
          onClose={close}
        />
      )}

      {overlay.kind === "edit" && overlayTask && (
        <TaskFormDialog
          mode="edit"
          offices={offices}
          initial={{
            title: overlayTask.title,
            description: overlayTask.description,
            officeId: overlayTask.officeId,
          }}
          choicesFor={choicesFor}
          assignee={overlayCard?.assignee ?? null}
          origin={taskOriginView(overlayTask, tasks, agents)}
          createdTasks={createdTasksView(overlayTask, tasks)}
          onOpenSource={openSource}
          routineLink={(() => {
            const link = taskRoutineLink(
              overlayTask.routine,
              overlayTask.routine ? routines.byId[overlayTask.routine.routineId] : undefined,
            );
            return link ? { ...link, onOpen: () => routines.open(link.routineId) } : null;
          })()}
          pending={busy}
          error={dialogError}
          onSubmit={(submission) => void submitForm(submission)}
          onClose={close}
        />
      )}

      {overlay.kind === "ceo" && overlayTask && (
        <CeoDialog
          task={{
            id: overlayTask.id,
            title: overlayTask.title,
            description: overlayTask.description,
          }}
          entry={ceo.requests[overlayTask.id]}
          agents={agents}
          ceo={ceo}
          onOpenShop={onOpenShop}
          onClose={close}
        />
      )}

      {overlay.kind === "result" && overlayTask && (
        <TaskResultDialog
          taskId={overlayTask.id}
          view={taskResultView(overlayTask, overlayAgent)}
          agent={overlayCard?.agent ?? null}
          assignee={overlayTask.groupId === null ? null : (overlayCard?.assignee ?? null)}
          pending={busy}
          error={dialogError}
          labels={reviewLabels(resultOf)}
          routine={taskRoutineLink(
            overlayTask.routine,
            overlayTask.routine ? routines.byId[overlayTask.routine.routineId] : undefined,
          )}
          onOpenRoutine={(routineId) => routines.open(routineId)}
          origin={taskOriginView(overlayTask, tasks, agents)}
          createdTasks={createdTasksView(overlayTask, tasks)}
          onOpenSource={openSource}
          history={
            resultOf ? (
              <section aria-labelledby={`${uid}-result-history`} className="flex flex-col gap-2">
                <h3 id={`${uid}-result-history`} className="text-sm font-bold">
                  Étapes du workflow
                </h3>
                {startedBy && <StartedByNote label={startedBy} />}
                <WorkflowHistory
                  items={runHistory(resultOf, agents, groups)}
                  labelledBy={`${uid}-result-history`}
                />
              </section>
            ) : null
          }
          onApprove={() => void finishReview(overlayTask.id, { action: "approve" })}
          onRework={(feedback) => void finishReview(overlayTask.id, { action: "rework", feedback })}
          onClose={close}
        />
      )}

      {overlay.kind === "confirm" && overlayTask && (
        <TaskConfirmDialog
          title={
            overlay.what === "delete"
              ? `Supprimer « ${overlayTask.title} » ?`
              : `Remettre « ${overlayTask.title} » à faire ?`
          }
          body={
            overlay.what === "delete"
              ? "La tâche disparaît du tableau, avec son résultat. Cette action est définitive."
              : `À utiliser seulement si ${agentName(overlayTask.agentId)} semble bloqué. La tâche repart dans « À faire » et ${overlayTask.groupId === null ? "lui sera confiée de nouveau" : "le premier agent libre du groupe la prendra"}. Si le travail continuait malgré tout sur l'ordinateur, elle attendra sa fin sans être lancée en double.`
          }
          keepLabel={overlay.what === "delete" ? "Garder la tâche" : "Laisser en cours"}
          confirmLabel={overlay.what === "delete" ? "Supprimer" : "Remettre à faire"}
          pending={busy}
          error={dialogError}
          onConfirm={() => void confirm(overlay.what, overlayTask.id)}
          onClose={close}
        />
      )}
    </div>
  );
}
