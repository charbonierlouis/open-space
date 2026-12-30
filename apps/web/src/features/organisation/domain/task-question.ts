import { MAX_AGENT_QUESTION_LENGTH, type Id } from "@open-space/shared/domain";
import { conflict, invalid, type OrganisationError } from "./errors";
import { ok, type Result } from "./result";
import {
  canFinish,
  forbidden,
  isAwaitingAnswer,
  type Task,
  type TaskExchange,
  type PendingQuestion,
} from "./task";
import { neutralizeMarkers } from "./task-prompt";

// Question d'un agent à l'utilisateur (#327) et réponse (#260). Une question peut attendre des heures :
// elle TERMINE la tentative, la tâche garde sa question, et la réponse relance une session neuve.

export { isAwaitingAnswer, type PendingQuestion, type TaskExchange };

/** Plafond de la réponse : refusée au-delà, jamais coupée en silence. */
export const MAX_AGENT_ANSWER_LENGTH = 2000;
/**
 * Échanges gardés par tâche, les plus récents : au-delà, le plus ancien est oublié. Borne le prompt
 * (≈ 60 000 caractères au pire) et la ligne en base ; le journal d'activité garde la trace des autres.
 */
export const MAX_TASK_EXCHANGES = 20;

/**
 * `task.question` : la tentative est finie, la tâche reste en cours mais n'a plus de session. Mêmes
 * gardes qu'une fin de session (`canFinish`) : un rejeu ou une ancienne tentative est refusé. La
 * question vient du navigateur, donc est revalidée.
 */
export function askQuestion(
  task: Task,
  input: { readonly agentId: Id; readonly attemptId: Id; readonly question: string },
  now: number,
): Result<Task, OrganisationError> {
  if (isAwaitingAnswer(task) || !canFinish(task, input.agentId, input.attemptId)) {
    return forbidden("poser une question sur", task);
  }
  const text = validateQuestion(input.question);
  if (!text.ok) return text;
  return ok({
    ...task,
    status: "in_progress",
    pendingQuestion: { text: text.value, askedAt: now, attemptId: input.attemptId },
    failure: null,
    attempt: null,
    pausedAt: null,
    updatedAt: now,
  });
}

export function validateQuestion(raw: string): Result<string, OrganisationError> {
  const text = raw.trim();
  return text === "" || text.length > MAX_AGENT_QUESTION_LENGTH
    ? invalid(
        "question",
        `La question doit contenir de 1 à ${MAX_AGENT_QUESTION_LENGTH} caractères.`,
      )
    : ok(text);
}

/** Règle de la saisie, partagée avec le navigateur : il refuse ce que le serveur refuserait. */
export function validateAnswer(raw: string): Result<string, OrganisationError> {
  const answer = raw.trim();
  if (answer === "") return invalid("answer", "Écrivez une réponse avant de l'envoyer.");
  return answer.length > MAX_AGENT_ANSWER_LENGTH
    ? invalid("answer", `La réponse ne doit pas dépasser ${MAX_AGENT_ANSWER_LENGTH} caractères.`)
    : ok(answer);
}

/**
 * Utilisateur : répond à la question en attente. `attemptId` désigne la question affichée : si l'agent
 * en a posé une autre depuis (autre onglet), la réponse ne lui est pas attribuée. La tâche redevient
 * « à faire », donc répartissable ; dans un workflow elle reste « en cours », c'est l'étape en attente
 * qui repart.
 */
export function answerQuestion(
  task: Task,
  input: { readonly attemptId: Id; readonly answer: string; readonly followsWorkflow: boolean },
  now: number,
): Result<Task, OrganisationError> {
  const pending = task.pendingQuestion;
  if (pending === null || pending.attemptId !== input.attemptId) {
    return conflict(
      "question_not_pending",
      "Cette question n'attend plus de réponse : elle a déjà été traitée.",
    );
  }
  const answer = validateAnswer(input.answer);
  if (!answer.ok) return answer;
  const exchange: TaskExchange = {
    question: pending.text,
    answer: answer.value,
    askedAt: pending.askedAt,
    answeredAt: now,
  };
  return ok({
    ...task,
    status: input.followsWorkflow ? task.status : "todo",
    pendingQuestion: null,
    exchanges: [...task.exchanges, exchange].slice(-MAX_TASK_EXCHANGES),
    updatedAt: now,
  });
}

export const EXCHANGES_START = "--- Tes questions et les réponses de l'utilisateur ---";
/** Étape de workflow : intitulé neutre, la question a pu être posée par l'agent d'une autre étape. */
export const STEP_EXCHANGES_START =
  "--- Questions posées sur cette tâche et réponses de l'utilisateur ---";
export const EXCHANGES_END = "--- Fin des questions et réponses ---";

const RESUME_NOTICE =
  "Tu reprends cette tâche dans une nouvelle session : le travail que tu avais commencé est déjà dans les fichiers du projet. Vérifie où il en est, puis continue avec ces réponses. Déclare de nouveau les fichiers que tu livres.";

/**
 * Bloc ajouté au prompt d'une tâche dont l'agent a déjà posé des questions ; `null` sans échange.
 * Comme les autres blocs, aucun contenu ne peut le refermer (`neutralizeMarkers`). Pour une étape de
 * workflow (`step`), seule celle qui a posé la question (`resuming`) reçoit la consigne de reprise.
 */
export function exchangesBlock(
  exchanges: readonly TaskExchange[] | undefined,
  step?: { readonly resuming: boolean },
): string | null {
  if (!exchanges || exchanges.length === 0) return null;
  const lines = exchanges.map(
    ({ question, answer }) =>
      `Question : ${neutralizeMarkers(question)}\nRéponse de l'utilisateur : ${neutralizeMarkers(answer)}`,
  );
  const start = step ? STEP_EXCHANGES_START : EXCHANGES_START;
  const block = `${start}\n${lines.join("\n\n")}\n${EXCHANGES_END}`;
  return step?.resuming === false ? block : `${block}\n\n${RESUME_NOTICE}`;
}
