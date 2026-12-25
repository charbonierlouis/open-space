import type { Id } from "@open-space/shared/domain";
import type { RunHistoryEntry, WorkflowRunView } from "../application/workflow-run-api";
import { dispatchWaitReason } from "../domain/dispatch";
import type { Office } from "../domain/office";
import { groupOfStep, type WorkflowStep } from "../domain/workflow";
import { clockLabel } from "./clock-label";
import { refusedCommandText } from "./refused-command";
import { groupLabel, type KnownGroups } from "./workflow-agents";
import { stepNumber } from "./workflow-step-order";

// Modèle de vue du suivi d'un workflow (#75) : résumé de carte, ligne du panneau agent, historique des
// étapes, actions disponibles et libellés de la validation. Fonctions pures sur l'exécution telle que
// l'API la renvoie ; les règles d'état (quand arrêter, relancer) reprennent celles du serveur.

type AgentName = { readonly id: Id; readonly name: string };

export type RunTone = "live" | "waiting" | "info" | "warning" | "alert";

const REMOVED_AGENT = "un agent retiré";

const agentName = (agents: readonly AgentName[], id: Id | null): string =>
  agents.find((agent) => agent.id === id)?.name ?? REMOVED_AGENT;

const stepOf = (run: WorkflowRunView, stepId: string): WorkflowStep | undefined =>
  run.steps.find((step) => step.id === stepId);

/** « Étape 2 sur 3 : Relire » : la position suit l'ordre du workflow, pas le parcours (les boucles reviennent). */
function stepPosition(run: WorkflowRunView, stepId: string): string {
  const title = stepOf(run, stepId)?.title ?? stepId;
  return `étape ${stepNumber(run.steps, stepId)} sur ${run.steps.length} : ${title}`;
}

const capitalize = (text: string) => text.charAt(0).toLocaleUpperCase("fr") + text.slice(1);

/** « Tour de correction 1/3 » dès qu'un contrôle a renvoyé le travail en arrière ; nul avant. */
export const loopLabel = (run: Pick<WorkflowRunView, "loops" | "maxLoops">): string | null =>
  run.loops > 0 ? `Tour de correction ${run.loops}/${run.maxLoops}` : null;

/**
 * Motif de la pause ; nul sans motif. Une commande refusée par l'ordinateur (#466) reprend la phrase des
 * tâches simples ; une pause décidée ensuite (groupe vidé…) garde son propre texte.
 */
function pauseReason(run: WorkflowRunView): string | null {
  if (!run.pauseMessage) return null;
  const last = run.history.at(-1);
  return last?.invalidCommand && last.failure === run.pauseMessage
    ? refusedCommandText(run.pauseMessage)
    : run.pauseMessage;
}

const isActive = (run: WorkflowRunView) => run.status === "running" || run.status === "paused";

/** Une session tourne (ou vient d'être réservée) pour l'étape courante. */
const hasLiveSession = (run: WorkflowRunView) => run.status === "running" && !run.awaitingDispatch;

/** « Léa · Développeurs » : l'agent qui a tenu l'étape, et son groupe si elle est confiée à un groupe (#418). */
function takenBy(
  step: WorkflowStep | undefined,
  agentId: Id,
  agents: readonly AgentName[],
  groups: KnownGroups,
): string {
  const groupId = step ? groupOfStep(step) : null;
  const group = groups?.find((candidate) => candidate.id === groupId);
  return group ? `${agentName(agents, agentId)} · ${group.name}` : agentName(agents, agentId);
}

/** Qui tient l'étape courante : son agent, ou son groupe tant qu'aucun membre ne la fait. */
function currentHolder(
  run: WorkflowRunView,
  agents: readonly AgentName[],
  groups: KnownGroups,
): string {
  const step = stepOf(run, run.currentStepId);
  const groupId = step ? groupOfStep(step) : null;
  if (groupId === null) return agentName(agents, step?.agentId ?? null);
  const last = run.history.at(-1);
  return last?.issue === "running" && last.stepId === run.currentStepId
    ? takenBy(step, last.agentId, agents, groups)
    : groupLabel(groupId, groups);
}

/** L'étape courante n'a pas encore de session sur l'ordinateur : en attente, ou réservée seulement. */
export const isSessionPending = (run: WorkflowRunView): boolean =>
  run.status === "running" && (run.awaitingDispatch || !run.launched);

/** Ligne de suivi de la carte « En cours » : l'étape, son agent et le tour de correction ; nulle hors exécution. */
export function runCardLine(
  run: WorkflowRunView,
  agents: readonly AgentName[],
  office?: Pick<Office, "workingDirectory">,
  groups: KnownGroups = null,
): { tone: RunTone; text: string } | null {
  if (!isActive(run)) return null;
  const position = stepPosition(run, run.currentStepId);
  const agent = currentHolder(run, agents, groups);
  if (run.status === "paused") {
    const reason = pauseReason(run);
    return {
      tone: "alert",
      text: `En pause à l'${position} (${agent}).${reason ? ` ${reason}` : ""}`,
    };
  }
  const parts = [capitalize(position), agent];
  // Même raison d'attente que les tâches à faire (#138) : le projet du bureau passe avant le lancement.
  const waitsForProject =
    run.awaitingDispatch &&
    office !== undefined &&
    dispatchWaitReason({ status: "in_progress", agentId: "step" }, office, true) ===
      "waiting_for_project";
  if (waitsForProject) parts.push("En attente : projet à choisir");
  else if (run.awaitingDispatch) parts.push("attend d'être lancée");
  const loop = loopLabel(run);
  if (loop) parts.push(loop);
  return {
    tone: waitsForProject ? "warning" : run.awaitingDispatch ? "info" : "live",
    text: parts.join(" · "),
  };
}

/** Ligne de l'onglet « En direct » du panneau de l'agent : l'étape de workflow en cours ; nulle hors exécution. */
export function panelStepLine(run: WorkflowRunView): string | null {
  if (!isActive(run)) return null;
  const head = run.status === "paused" ? "Workflow en pause" : "Workflow";
  const loop = loopLabel(run);
  return `${head} · ${stepPosition(run, run.currentStepId)}${loop ? ` · ${loop}` : ""}`;
}

// --- Historique ---------------------------------------------------------------------------------

export type HistoryTone = "ok" | "ko" | "failed" | "running" | "pending";

export interface HistoryItem {
  readonly key: string;
  /** Numéro de l'étape dans le workflow (celui de l'éditeur) ; une boucle revient sur le même. */
  readonly position: number;
  readonly title: string;
  readonly kind: "Travail" | "Contrôle";
  readonly agent: string;
  /** Heure de début (« 10 h 05 ») ; vide pour une étape pas encore partie. */
  readonly time: string;
  readonly outcome: string;
  readonly tone: HistoryTone;
  /** Résultat de l'étape en texte brut (tronqué par le serveur) ; nul tant qu'elle n'est pas finie. */
  readonly result: string | null;
  readonly resultTruncated: boolean;
  /** Avis ou remarques du relecteur, en entier ; nul sans verdict (ou verdict manquant). */
  readonly commentLabel: string | null;
  readonly comment: string | null;
  /** Le relecteur n'a pas conclu : explication à la place du texte technique du verdict. */
  readonly missingNote: string | null;
  readonly failure: string | null;
}

export const MISSING_VERDICT_NOTE =
  "Le relecteur n'a pas rendu de verdict : c'est traité comme « ce n'est pas bon ».";

function outcomeOf(
  record: RunHistoryEntry,
  kind: HistoryItem["kind"],
): Pick<HistoryItem, "outcome" | "tone"> {
  switch (record.issue) {
    case "running":
      return { outcome: "En cours", tone: "running" };
    case "ok":
      return kind === "Contrôle"
        ? { outcome: "C'est bon", tone: "ok" }
        : { outcome: "Terminé", tone: "ok" };
    case "ko":
      return { outcome: "Ce n'est pas bon", tone: "ko" };
    case "failed":
      return { outcome: "Échec", tone: "failed" };
  }
}

function toItem(
  run: WorkflowRunView,
  record: RunHistoryEntry,
  agents: readonly AgentName[],
  groups: KnownGroups,
): HistoryItem {
  const step = stepOf(run, record.stepId);
  const kind = step?.type === "check" ? "Contrôle" : "Travail";
  const { verdict } = record;
  const readable = verdict !== null && !verdict.missing;
  return {
    key: record.attemptId,
    position: stepNumber(run.steps, record.stepId),
    title: step?.title ?? record.stepId,
    kind,
    agent: takenBy(step, record.agentId, agents, groups),
    time: clockLabel(record.startedAt),
    ...outcomeOf(record, kind),
    result: record.result,
    resultTruncated: record.resultTruncated,
    commentLabel: readable
      ? verdict.outcome === "ok"
        ? "Avis du relecteur"
        : "Remarques du relecteur"
      : null,
    comment: readable ? verdict.comment : null,
    missingNote: verdict?.missing ? MISSING_VERDICT_NOTE : null,
    failure: record.failure,
  };
}

/** Les étapes dans l'ordre où elles ont eu lieu, puis l'étape en attente de départ s'il y en a une. */
export function runHistory(
  run: WorkflowRunView,
  agents: readonly AgentName[],
  groups: KnownGroups = null,
): HistoryItem[] {
  const items = run.history.map((record) => toItem(run, record, agents, groups));
  if (run.status === "running" && run.awaitingDispatch) {
    const step = stepOf(run, run.currentStepId);
    items.push({
      key: `pending-${run.currentStepId}`,
      position: stepNumber(run.steps, run.currentStepId),
      title: step?.title ?? run.currentStepId,
      kind: step?.type === "check" ? "Contrôle" : "Travail",
      agent: currentHolder(run, agents, groups),
      time: "",
      outcome: "En attente de départ",
      tone: "pending",
      result: null,
      resultTruncated: false,
      commentLabel: null,
      comment: null,
      missingNote: null,
      failure: null,
    });
  }
  return items;
}

// --- Actions ------------------------------------------------------------------------------------

export const STOP_BLOCKED_HINT =
  "Une étape est en cours : attendez sa fin pour arrêter le workflow.";

export interface RunActions {
  /** « Relancer l'étape » (depuis la pause seulement). */
  readonly retry: boolean;
  /** « Arrêter le workflow » : masqué hors exécution, désactivé (avec `stopHint`) pendant une session. */
  readonly stop: "hidden" | "enabled" | "disabled";
  readonly stopHint: string | null;
}

/** Ce que l'écran propose, selon les mêmes règles que le serveur (qui reste l'autorité). */
export function runActions(run: WorkflowRunView): RunActions {
  if (run.status === "paused") {
    return { retry: true, stop: "enabled", stopHint: null };
  }
  if (run.status === "running") {
    return hasLiveSession(run)
      ? { retry: false, stop: "disabled", stopHint: STOP_BLOCKED_HINT }
      : { retry: false, stop: "enabled", stopHint: null };
  }
  return { retry: false, stop: "hidden", stopHint: null };
}

/** Libellés de la validation : « Valider quand même » quand le workflow s'est arrêté pour trop de corrections. */
export function reviewLabels(run: WorkflowRunView | null): {
  approveLabel: string;
  reworkLabel: string;
  note: string | null;
} {
  const tooMany =
    run !== null && run.current && run.status === "stopped" && run.stopReason === "too_many_loops";
  return {
    approveLabel: tooMany ? "Valider quand même" : "Valider",
    reworkLabel: "Redemander",
    note: tooMany ? (run.stopMessage ?? "Trop de corrections : à vous de décider") : null,
  };
}

/** L'exécution à montrer avec le résultat d'une tâche à valider : seulement celle qui l'a produit. */
export const resultRun = (run: WorkflowRunView | undefined): WorkflowRunView | null =>
  run !== undefined && run.current ? run : null;
