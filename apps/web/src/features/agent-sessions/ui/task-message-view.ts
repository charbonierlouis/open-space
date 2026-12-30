import {
  MAX_TASK_MESSAGE_LENGTH,
  type TaskMessageRejectionReason,
} from "@open-space/shared/domain";
import type { AttemptBoard } from "../domain/task-attempts";
import { checkTaskMessage, type TaskMessageDelivery } from "../domain/task-message";

/** La tâche en cours de l'agent ; sans tentative annoncée, on ne peut pas encore lui écrire. */
export interface MessageTask {
  readonly taskId: string;
  readonly title: string;
  readonly attemptId?: string;
}

/** La liaison coupée efface les tentatives, pas la tâche : les deux se lisent séparément. */
export function messageTask(
  current: { readonly taskId: string; readonly title: string } | null,
  attempts: AttemptBoard,
): MessageTask | null {
  if (!current) return null;
  const { taskId, title } = current;
  const attemptId = attempts[taskId];
  return { taskId, title, ...(attemptId === undefined ? {} : { attemptId }) };
}

export interface TaskMessageViewInput {
  readonly name: string;
  readonly availability: "available" | "offline" | "outdated";
  /** La tâche visée tourne encore. */
  readonly running: boolean;
  /** L'ordinateur a annoncé la tentative que le message visera. */
  readonly attemptKnown: boolean;
  /** Titre de la tâche pour laquelle le texte a été saisi, si ce n'est plus celle en cours. */
  readonly draftFor: string | null;
  /** La tâche est en pause (#423) : le message attend la reprise. */
  readonly paused?: boolean;
  readonly draft: string;
  /** Dernier envoi du texte saisi ; `sent` faux : l'ordinateur n'était pas relié. */
  readonly attempt: { readonly messageId: string; readonly sent: boolean } | null;
  /** Entrée du journal de cet envoi. */
  readonly entry:
    | {
        readonly delivery?: TaskMessageDelivery;
        readonly rejection?: TaskMessageRejectionReason;
      }
    | undefined;
}

export interface TaskMessageView {
  readonly visible: boolean;
  readonly label: string;
  readonly placeholder: string;
  readonly help: string;
  readonly sendLabel: string;
  readonly canSend: boolean;
  readonly disabled: boolean;
  readonly readOnly: boolean;
  readonly tooLong: string | null;
  /** Pourquoi on ne peut pas écrire maintenant. */
  readonly notice: string | null;
  /** Échec du dernier envoi. */
  readonly error: string | null;
  readonly canCopy: boolean;
  /** Annonce pour les lecteurs d'écran (envoi, réception). */
  readonly announcement: string;
}

/** Le message est arrivé à l'agent : le champ peut être vidé. */
export const isDelivered = (delivery: TaskMessageDelivery | undefined): boolean =>
  delivery === "sent" || delivery === "read";

const notSent = (cause: string) =>
  `Le message n'a pas été envoyé : ${cause}. Votre texte est conservé.`;

function failure({ name, attempt, entry }: TaskMessageViewInput): string | null {
  if (!attempt) return null;
  if (!attempt.sent) return notSent("l'ordinateur n'est pas relié");
  if (entry?.delivery === "unconfirmed") {
    return "Le message n'a peut-être pas été envoyé : la liaison avec l'ordinateur a été coupée. Votre texte est conservé.";
  }
  if (entry?.delivery !== "rejected") return null;
  switch (entry.rejection) {
    case "attempt_mismatch":
      return notSent("la tâche a été relancée entre-temps");
    case "too_many_pending":
      return notSent(`${name} n'a pas encore lu vos derniers messages`);
    default:
      return notSent(`${name} a terminé sa tâche`);
  }
}

function blocked(input: TaskMessageViewInput): string | null {
  const { name, availability, running, attemptKnown, draftFor } = input;
  if (running && draftFor !== null) {
    return `Ce message était pour « ${draftFor} ». Copiez-le ou effacez le champ avant d'écrire à ${name}.`;
  }
  if (!running) {
    return `La tâche est terminée : on ne peut plus écrire à ${name}. Créez une nouvelle tâche.`;
  }
  if (availability === "offline") {
    return `L'ordinateur n'est pas relié : impossible d'écrire à ${name}. Ouvrez Open Space sur votre ordinateur.`;
  }
  if (availability === "outdated") {
    return `L'assistant de votre ordinateur est trop ancien pour écrire à ${name} pendant sa tâche. Mettez à jour l'assistant.`;
  }
  if (!attemptKnown) {
    return `La liaison avec la tâche s'établit : patientez un instant avant d'écrire à ${name}.`;
  }
  return null;
}

/** Ce que montre le champ « Écrire à… » (#421), sans rien connaître de React. */
export function taskMessageView(input: TaskMessageViewInput): TaskMessageView {
  const { name, availability, running, draft, attempt, entry } = input;
  const checked = checkTaskMessage(draft);
  const sending = attempt?.sent === true && entry?.delivery === "sending";
  const error = failure(input);
  const notice = blocked(input);
  let announcement = "";
  if (entry?.delivery === "sent") announcement = `Message envoyé à ${name}.`;
  if (entry?.delivery === "read") announcement = `${name} a reçu votre message.`;
  return {
    visible: running || draft !== "",
    label: `Écrire à ${name}`,
    placeholder: "Ex. : utilise plutôt le bleu de la charte",
    help: `${input.paused ? "Votre message sera lu à la reprise." : `${name} le lira à son prochain pas, sans arrêter sa tâche.`} ${MAX_TASK_MESSAGE_LENGTH} caractères maximum. Ctrl + Entrée pour envoyer.`,
    sendLabel: sending ? "Envoi…" : "Envoyer",
    canSend: notice === null && !sending && checked.kind === "valid",
    disabled: running && availability === "outdated",
    readOnly: !running || sending,
    tooLong:
      checked.kind === "too_long"
        ? `Message trop long : ${checked.length} / ${MAX_TASK_MESSAGE_LENGTH} caractères. Raccourcissez-le de ${checked.excess} caractères.`
        : null,
    notice,
    error,
    canCopy: draft !== "" && (!running || input.draftFor !== null || error !== null),
    announcement,
  };
}
