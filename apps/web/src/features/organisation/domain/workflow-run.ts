import type { Id, StepVerdict } from "@open-space/shared/domain";
import type { Agent } from "./agent";
import type { AgentGroup } from "./agent-group";
import { isCeoAgent } from "./ceo";
import type { Creation } from "./entity";
import { conflict, invalid, unknownReference, type OrganisationError } from "./errors";
import { ok, type Result } from "./result";
import { checkOutcome } from "./step-verdict";
import { groupOfStep, type Workflow, type WorkflowStep } from "./workflow";
import type { StepHolder } from "./workflow-task";

// Exécution d'un workflow sur une tâche (#73) : agrégat pur. Il porte l'étape courante, l'agent de
// chaque étape (déduit des étapes au lancement), un instantané des étapes (modifier le workflow ensuite ne touche
// pas une exécution en cours), le compteur de tours de correction et l'historique. L'enchaînement
// (quelle étape ensuite, quand s'arrêter) vit ici ; les adapters ne décident de rien.
//
// Cycle de vie d'une étape : « en attente de répartition » (`currentAttemptId` nul, statut
// `running`) → lancée (`stepStarted`, tentative réservée) → terminée (`stepCompleted`) ou en échec
// (`stepFailed`, workflow en pause). Toute fin n'est acceptée que pour la tentative en cours : un
// événement rejoué ou tardif est ignoré, jamais appliqué deux fois.

/** Motif affiché quand les corrections dépassent la limite de tours. */
export const TOO_MANY_LOOPS_MESSAGE = "Trop de corrections : à vous de décider";
/** Motif affiché sur la tâche quand l'utilisateur arrête le workflow avant la fin. */
export const STOPPED_BY_USER_MESSAGE = "Workflow arrêté avant la fin : à vous de décider.";
/** Plafond du résultat gardé dans l'historique (le dernier travail, lui, est conservé en entier). */
export const MAX_HISTORY_RESULT_LENGTH = 2000;

export type WorkflowRunStatus = "running" | "paused" | "completed" | "stopped";
export type StopReason = "too_many_loops" | "user";
/** Issue d'une étape : en cours, bonne, pas bonne (contrôle KO), ou en échec (session). */
export type StepIssue = "running" | "ok" | "ko" | "failed";

export interface StepRecord {
  readonly stepId: string;
  readonly agentId: Id;
  readonly attemptId: Id;
  readonly startedAt: number;
  readonly finishedAt: number | null;
  readonly issue: StepIssue;
  /** Résultat de l'étape, tronqué à `MAX_HISTORY_RESULT_LENGTH` ; nul tant qu'elle n'est pas finie. */
  readonly result: string | null;
  readonly resultTruncated: boolean;
  readonly verdict: StepVerdict | null;
  /** Message de l'échec, pour une étape en échec. */
  readonly failure: string | null;
  /** Échec dû à une commande refusée par l'ordinateur (`invalid_command`, #466) ; absent sinon. */
  readonly invalidCommand?: true;
  /** Instant où le bridge a confirmé le démarrage (`task.started`) ; nul tant que la session n'a pas démarré. */
  readonly launchedAt: number | null;
}

/** Trace de l'agent qui a lancé une exécution (#213) : l'agent, la tâche source et la demande. */
export interface WorkflowRunStartedByAgent {
  readonly agentId: Id;
  readonly sourceTaskId: Id;
  readonly requestId: string;
}

export interface WorkflowRun {
  readonly id: Id;
  readonly taskId: Id;
  readonly workflowId: string;
  /** Instantané des étapes au lancement, chacune avec son agent ou son groupe. */
  readonly steps: readonly WorkflowStep[];
  readonly maxLoops: number;
  /** Étape à exécuter (ou en cours) ; l'exécution terminée garde la dernière. */
  readonly currentStepId: string;
  /** Tentative de l'étape lancée ; nulle tant qu'elle attend la répartition (ou en pause). */
  readonly currentAttemptId: Id | null;
  /** Tours de correction (KO suivi d'une étape). */
  readonly loops: number;
  readonly status: WorkflowRunStatus;
  readonly stopReason: StopReason | null;
  /** Motif de la pause (échec d'étape, agent indisponible). */
  readonly pauseMessage: string | null;
  /** Remarques du dernier KO, pour l'étape atteinte par `onKo` (nul sinon). */
  readonly pendingKoComment: string | null;
  /** Résultat de la dernière étape de travail : contexte de l'étape suivante. */
  readonly lastWork: { readonly result: string; readonly truncated: boolean } | null;
  readonly history: readonly StepRecord[];
  /** Agent qui a lancé l'exécution pendant une tâche (#213) ; `null` : lancée par l'utilisateur. */
  readonly startedByAgent: WorkflowRunStartedByAgent | null;
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** Suite décidée à la fin d'une étape. */
export type StepDecision =
  | { readonly kind: "next"; readonly stepId: string; readonly viaKo: boolean }
  | { readonly kind: "finished" }
  | { readonly kind: "too_many_loops" };

type AgentRef = Pick<Agent, "id" | "officeId" | "kind">;
type GroupRef = Pick<AgentGroup, "id" | "name" | "officeId" | "memberIds">;

/** L'équipe au moment où une étape se prépare. */
export interface StepTeam {
  readonly agents: readonly AgentRef[];
  readonly groups?: readonly GroupRef[];
}

export const isRunActive = (run: Pick<WorkflowRun, "status">): boolean =>
  run.status === "running" || run.status === "paused";

/**
 * L'exécution explique-t-elle la tâche aujourd'hui ? Oui tant qu'elle est active ; une fois finie ou
 * arrêtée, seulement si la tâche est « À valider » et n'a pas été réécrite depuis (la fin d'exécution et la
 * mise « À valider » partagent le même instant). Redemandée puis refaite sans workflow, la tâche est réécrite
 * après la fin : l'ancienne exécution n'a plus rien à dire de son résultat.
 */
export const isCurrentRun = (
  run: Pick<WorkflowRun, "status" | "updatedAt">,
  task: { readonly status: string; readonly updatedAt: number },
): boolean =>
  run.status === "running" ||
  run.status === "paused" ||
  (task.status === "review" && task.updatedAt <= run.updatedAt);

export type WorkflowProgressStatus = "running" | "paused" | "done" | "stopped";

/** Où en est une exécution, en bref (#234) : « étape 2 sur 4, Dév, en cours ». */
export interface WorkflowProgress {
  /** Place de l'étape courante dans le workflow, à partir de 1 ; la dernière atteinte une fois finie. */
  readonly stepIndex: number;
  readonly stepCount: number;
  readonly stepTitle: string;
  readonly status: WorkflowProgressStatus;
}

const PROGRESS_STATUS: Record<WorkflowRunStatus, WorkflowProgressStatus> = {
  running: "running",
  paused: "paused",
  completed: "done",
  stopped: "stopped",
};

export const workflowProgress = (run: WorkflowRun): WorkflowProgress => ({
  stepIndex: run.steps.findIndex((step) => step.id === run.currentStepId) + 1,
  stepCount: run.steps.length,
  stepTitle: currentStep(run).title,
  status: PROGRESS_STATUS[run.status],
});

/** Étape à lancer, pas encore réservée par la répartition. */
export const isAwaitingDispatch = (run: WorkflowRun): boolean =>
  run.status === "running" && run.currentAttemptId === null;

/** Une session tourne (ou vient d'être réservée) pour l'étape courante. */
export const hasLiveAttempt = (run: WorkflowRun): boolean =>
  run.status === "running" && run.currentAttemptId !== null;

export function currentStep(run: WorkflowRun): WorkflowStep {
  const step = run.steps.find((candidate) => candidate.id === run.currentStepId);
  if (!step) throw new Error(`Étape inconnue dans l'exécution : « ${run.currentStepId} ».`);
  return step;
}

/**
 * Début du passage dans l'étape courante : fin de l'étape précédente, ou lancement de l'exécution. Un
 * échec ne fait pas changer d'étape : relancée, elle poursuit le même passage.
 */
export const currentStepSince = (run: WorkflowRun): number =>
  run.history.findLast((record) => record.issue === "ok" || record.issue === "ko")?.finishedAt ??
  run.createdAt;

/** Agent d'une étape confiée à un agent (l'instantané le donne dès le lancement ; jamais pour un groupe). */
export const agentOfStep = (_run: WorkflowRun, step: Pick<WorkflowStep, "agentId">): Id =>
  step.agentId as Id;

/** Champ de l'agent d'une étape, pour rattacher une erreur à cette étape (`steps.N.agentId`). */
export const stepAgentField = (
  steps: readonly Pick<WorkflowStep, "id">[],
  stepId: string,
): string => `steps.${steps.findIndex((step) => step.id === stepId)}.agentId`;

/** Un agent peut tenir une étape : embauché (pas le CEO) et rangé dans un bureau. */
export function checkStepAgent(
  agent: AgentRef | undefined,
  field: string,
): Result<AgentRef, OrganisationError> {
  if (!agent) return unknownReference(field, "Cet agent n'existe pas dans l'entreprise.");
  if (isCeoAgent(agent)) return invalid(field, "Le CEO ne peut pas tenir une étape de workflow.");
  if (agent.officeId === null) {
    return invalid(field, "Cet agent n'a pas de bureau : placez-le dans un bureau d'abord.");
  }
  return ok(agent);
}

/** Un groupe peut tenir l'étape en cours : il existe encore et a au moins un membre (#417). */
function checkStepGroup(
  group: GroupRef | undefined,
  step: Pick<WorkflowStep, "title">,
  field: string,
): Result<GroupRef, OrganisationError> {
  if (!group) {
    return unknownReference(
      field,
      `Le groupe de l'étape « ${step.title} » a été supprimé : arrêtez le workflow.`,
    );
  }
  if (group.memberIds.length === 0) {
    return invalid(
      field,
      `Le groupe « ${group.name} » est vide. Ajoutez un agent à ce groupe, puis relancez l'étape « ${step.title} ».`,
    );
  }
  return ok(group);
}

/** Dernier agent à avoir terminé l'étape courante (tour précédent d'une boucle), s'il est encore membre. */
function previousHolder(run: WorkflowRun, group: GroupRef): Id | null {
  const last = run.history.findLast(
    (record) =>
      record.stepId === run.currentStepId && (record.issue === "ok" || record.issue === "ko"),
  );
  return last && group.memberIds.includes(last.agentId) ? last.agentId : null;
}

/**
 * Qui tient l'étape courante, ou pourquoi personne ne le peut. Une étape de groupe (#417) n'a pas encore
 * d'agent : la répartition le choisira. Dans une boucle, elle revient à celui qui l'avait tenue, sauf
 * `fresh` (relance après une pause) : tout le groupe peut alors la prendre.
 */
export function stepHolder(
  run: WorkflowRun,
  team: StepTeam,
  { fresh = false }: { readonly fresh?: boolean } = {},
): Result<StepHolder, OrganisationError> {
  const step = currentStep(run);
  const field = stepAgentField(run.steps, step.id);
  const groupId = groupOfStep(step);
  if (groupId === null) {
    return checkStepAgent(
      team.agents.find((agent) => agent.id === agentOfStep(run, step)),
      field,
    );
  }
  const group = checkStepGroup(
    team.groups?.find((candidate) => candidate.id === groupId),
    step,
    field,
  );
  if (!group.ok) return group;
  return ok({
    groupId,
    officeId: group.value.officeId,
    agentId: fresh ? null : previousHolder(run, group.value),
  });
}

/** Contrôle : l'agent qui a fait le dernier travail, à qui l'on préfère un autre membre du groupe. */
export function authorToAvoid(run: WorkflowRun): Id | null {
  if (currentStep(run).type !== "check") return null;
  const work = new Set(run.steps.filter((step) => step.type === "work").map((step) => step.id));
  return (
    run.history.findLast((record) => record.issue === "ok" && work.has(record.stepId))?.agentId ??
    null
  );
}

/**
 * L'étape en attente peut-elle être lancée ? Motif en français si son agent n'existe plus, n'a plus de
 * bureau, ou n'est plus dans le bureau de la tâche (il a changé de bureau), ou si son groupe est vide ;
 * `null` sinon.
 */
export function stepAgentProblem(
  run: WorkflowRun,
  task: { readonly officeId: Id },
  agents: readonly AgentRef[],
  groups: readonly GroupRef[] = [],
): string | null {
  const checked = stepHolder(run, { agents, groups });
  if (!checked.ok) return checked.error.message;
  return checked.value.officeId === task.officeId
    ? null
    : "L'agent de l'étape a changé de bureau : relancez l'étape pour le suivre, ou arrêtez le workflow.";
}

/**
 * Lance une exécution. Un workflow par défaut est générique (sans agent) : il se duplique d'abord. Pour
 * un workflow de l'entreprise, chaque étape désigne un agent embauché (pas le CEO) rangé dans un bureau, ou
 * un groupe qui a au moins un membre (#417) ; sinon le lancement est refusé, l'erreur désignant l'étape
 * (`steps.N.agentId`). L'affectation est l'instantané des étapes : elle ne change plus pour cette exécution.
 */
export function startWorkflowRun(
  { id, now }: Creation,
  input: {
    taskId: Id;
    workflow: Pick<Workflow, "id" | "origin" | "steps" | "startStepId" | "maxLoops">;
    agents: readonly AgentRef[];
    groups?: readonly GroupRef[];
    /** Trace de l'agent qui lance (#213) ; absente : lancement par l'utilisateur. */
    startedByAgent?: WorkflowRunStartedByAgent;
  },
): Result<WorkflowRun, OrganisationError> {
  if (input.workflow.origin === "builtin") {
    return conflict(
      "workflow_not_launchable",
      "Un workflow par défaut ne se lance pas tel quel : dupliquez-le, puis choisissez un agent pour chaque étape.",
    );
  }
  for (const [index, step] of input.workflow.steps.entries()) {
    const field = `steps.${index}.agentId`;
    const groupId = groupOfStep(step);
    if (groupId !== null) {
      const group = input.groups?.find((candidate) => candidate.id === groupId);
      if (!group) {
        return invalid(
          field,
          `Groupe supprimé : choisissez un autre destinataire pour l'étape « ${step.title} ».`,
        );
      }
      if (group.memberIds.length === 0) {
        return invalid(
          field,
          `Étape « ${step.title} » : le groupe « ${group.name} » est vide. Ajoutez-lui un agent ou choisissez un autre destinataire.`,
        );
      }
      continue;
    }
    if (step.agentId === null) {
      return invalid(field, `Choisissez un agent pour l'étape « ${step.title} ».`);
    }
    const checked = checkStepAgent(
      input.agents.find((agent) => agent.id === step.agentId),
      field,
    );
    if (!checked.ok) {
      const message =
        checked.error.code === "unknown_reference"
          ? `Agent renvoyé : choisissez-en un autre pour l'étape « ${step.title} ».`
          : `Étape « ${step.title} » : ${checked.error.message}`;
      return { ok: false, error: { ...checked.error, message } };
    }
  }
  return ok({
    id,
    taskId: input.taskId,
    workflowId: input.workflow.id,
    steps: structuredClone(input.workflow.steps) as WorkflowStep[],
    maxLoops: input.workflow.maxLoops,
    currentStepId: input.workflow.startStepId,
    currentAttemptId: null,
    loops: 0,
    status: "running",
    stopReason: null,
    pauseMessage: null,
    pendingKoComment: null,
    lastWork: null,
    history: [],
    startedByAgent: input.startedByAgent ?? null,
    createdAt: now,
    updatedAt: now,
  });
}

const refused = (message: string): Result<never, OrganisationError> =>
  conflict("invalid_transition", message);

/**
 * L'étape en attente est lancée sous une tentative neuve (réservée par la répartition). `agentId` : l'agent
 * qu'elle a choisi ; il n'est connu d'avance que pour une étape confiée à un agent.
 */
export function stepStarted(
  run: WorkflowRun,
  attemptId: Id,
  now: number,
  agentId: Id = agentOfStep(run, currentStep(run)),
): Result<WorkflowRun, OrganisationError> {
  if (!isAwaitingDispatch(run)) return refused("Aucune étape n'attend d'être lancée.");
  const step = currentStep(run);
  const record: StepRecord = {
    stepId: step.id,
    agentId,
    attemptId,
    startedAt: now,
    finishedAt: null,
    issue: "running",
    result: null,
    resultTruncated: false,
    verdict: null,
    failure: null,
    launchedAt: null,
  };
  return ok({
    ...run,
    currentAttemptId: attemptId,
    history: [...run.history, record],
    updatedAt: now,
  });
}

/** La fin ou l'échec concerne-t-il bien l'étape en cours (tentative et agent) ? */
function ownsCurrentStep(run: WorkflowRun, attemptId: Id, agentId: Id): boolean {
  return (
    hasLiveAttempt(run) &&
    run.currentAttemptId === attemptId &&
    run.history.at(-1)?.attemptId === attemptId &&
    run.history.at(-1)?.agentId === agentId
  );
}

/**
 * Le bridge confirme le démarrage de la tentative courante (`task.started`). `null` si l'événement ne
 * la concerne pas ou a déjà été noté (rejeu).
 */
export function stepLaunched(
  run: WorkflowRun,
  input: { attemptId: Id; agentId: Id },
  now: number,
): WorkflowRun | null {
  if (!ownsCurrentStep(run, input.attemptId, input.agentId)) return null;
  if (run.history.at(-1)?.launchedAt != null) return null;
  return { ...run, history: withLastRecord(run, { launchedAt: now }), updatedAt: now };
}

/**
 * Une réservation que le bridge n'a jamais démarrée (expirée) : l'étape n'a pas eu lieu, elle retourne
 * en attente de répartition et sa tentative disparaît de l'historique.
 */
export function stepAbandoned(run: WorkflowRun, now: number): WorkflowRun {
  return {
    ...run,
    currentAttemptId: null,
    history: run.history.slice(0, -1),
    updatedAt: now,
  };
}

const withLastRecord = (run: WorkflowRun, change: Partial<StepRecord>): StepRecord[] =>
  run.history.map((record, index) =>
    index === run.history.length - 1 ? { ...record, ...change } : record,
  );

/**
 * Fin d'une étape : choisit la suite selon son type et son verdict. Étape de travail → sa suite.
 * Contrôle : OK → `onOk` ; pas bon (ou sans verdict) → `onKo`, un tour de correction de plus, et au-delà
 * de `maxLoops` l'exécution s'arrête (« trop de corrections »). Ignorée si la tentative n'est pas
 * celle de l'étape en cours (rejeu, fin tardive).
 */
export function stepCompleted(
  run: WorkflowRun,
  input: {
    attemptId: Id;
    agentId: Id;
    result: string;
    resultTruncated: boolean;
    verdict?: StepVerdict;
  },
  now: number,
):
  | { readonly outcome: "ignored" }
  | { readonly outcome: "applied"; readonly run: WorkflowRun; readonly decision: StepDecision } {
  if (!ownsCurrentStep(run, input.attemptId, input.agentId)) return { outcome: "ignored" };
  const step = currentStep(run);
  const verdict = checkOutcome(step.type, input.verdict) ?? null;
  const isKo = verdict?.outcome === "ko";
  const stored = input.result.slice(0, MAX_HISTORY_RESULT_LENGTH);
  const history = withLastRecord(run, {
    finishedAt: now,
    issue: isKo ? "ko" : "ok",
    result: stored,
    resultTruncated: input.resultTruncated || stored.length < input.result.length,
    verdict,
  });
  const lastWork =
    step.type === "work"
      ? { result: input.result, truncated: input.resultTruncated }
      : run.lastWork;
  const base = { ...run, history, lastWork, updatedAt: now };
  const continuation = step.type === "work" ? step.next : isKo ? step.onKo : step.onOk;

  if (continuation.kind === "end") {
    return {
      outcome: "applied",
      run: { ...base, status: "completed", currentAttemptId: null, pendingKoComment: null },
      decision: { kind: "finished" },
    };
  }
  const loops = isKo ? run.loops + 1 : run.loops;
  if (loops > run.maxLoops) {
    return {
      outcome: "applied",
      run: {
        ...base,
        loops,
        status: "stopped",
        stopReason: "too_many_loops",
        currentAttemptId: null,
        pendingKoComment: verdict?.comment ?? null,
      },
      decision: { kind: "too_many_loops" },
    };
  }
  return {
    outcome: "applied",
    run: {
      ...base,
      loops,
      currentStepId: continuation.stepId,
      currentAttemptId: null,
      pendingKoComment: isKo ? (verdict?.comment ?? null) : null,
    },
    decision: { kind: "next", stepId: continuation.stepId, viaKo: isKo },
  };
}

/** Échec de la session de l'étape (interrompue, perdue, refusée) : le workflow se met en pause. */
export function stepFailed(
  run: WorkflowRun,
  input: { attemptId: Id; agentId: Id; message: string; invalidCommand?: boolean },
  now: number,
): { readonly outcome: "ignored" } | { readonly outcome: "applied"; readonly run: WorkflowRun } {
  if (!ownsCurrentStep(run, input.attemptId, input.agentId)) return { outcome: "ignored" };
  return {
    outcome: "applied",
    run: {
      ...run,
      status: "paused",
      currentAttemptId: null,
      pauseMessage: input.message,
      history: withLastRecord(run, {
        finishedAt: now,
        issue: "failed",
        failure: input.message,
        ...(input.invalidCommand && { invalidCommand: true }),
      }),
      updatedAt: now,
    },
  };
}

/**
 * La session de l'étape a été coupée par la limite d'utilisation de Claude (#15) : l'étape n'a pas
 * abouti, elle retourne en attente de répartition (sa tentative disparaît de l'historique) ; le
 * workflow n'est pas mis en pause et reprend seul quand la répartition rouvre.
 */
export function stepRequeued(
  run: WorkflowRun,
  input: { attemptId: Id; agentId: Id },
  now: number,
): { readonly outcome: "ignored" } | { readonly outcome: "applied"; readonly run: WorkflowRun } {
  if (!ownsCurrentStep(run, input.attemptId, input.agentId)) return { outcome: "ignored" };
  return { outcome: "applied", run: stepAbandoned(run, now) };
}

/** L'étape en attente ne peut pas être lancée (agent introuvable…) : pause avec le motif. */
export function stepUnavailable(run: WorkflowRun, message: string, now: number): WorkflowRun {
  return {
    ...run,
    status: "paused",
    currentAttemptId: null,
    pauseMessage: message,
    updatedAt: now,
  };
}

/** « Relancer l'étape » : depuis la pause, la même étape repart sous une nouvelle tentative. */
export function retryRun(run: WorkflowRun, now: number): Result<WorkflowRun, OrganisationError> {
  if (run.status !== "paused") return refused("Seul un workflow en pause peut être relancé.");
  return ok({
    ...run,
    status: "running",
    currentAttemptId: null,
    pauseMessage: null,
    updatedAt: now,
  });
}

/**
 * « Arrêter le workflow » : refusé pendant qu'une session tourne (sa fin serait perdue) ou une fois
 * l'exécution terminée.
 */
export function stopRun(run: WorkflowRun, now: number): Result<WorkflowRun, OrganisationError> {
  if (!isRunActive(run)) return refused("Ce workflow est déjà terminé.");
  if (hasLiveAttempt(run)) return refused("Une étape est en cours : attendez sa fin ou sa pause.");
  return ok({
    ...run,
    status: "stopped",
    stopReason: "user",
    currentAttemptId: null,
    pauseMessage: null,
    updatedAt: now,
  });
}
