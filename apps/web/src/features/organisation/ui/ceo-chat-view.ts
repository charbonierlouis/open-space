import type { Id } from "@open-space/shared/domain";
import type {
  CeoChatAvailability,
  CeoChatState,
  Exchange,
  ProposalProgress,
} from "../application/ceo-chat";
import type { ProposalCorrections } from "../application/conversation-api";
import { MAX_CHAT_TITLE_LENGTH } from "../domain/ceo-chat";
import { MAX_USER_MESSAGE_LENGTH, type ConversationMessage } from "../domain/conversation";
import { nextOccurrences } from "../domain/routine";
import { isValidTimeZone } from "../domain/routine-time";
import { summarizeSchedule } from "../domain/routine-summary";
import { runLabel } from "./routine-format";

// Modèles de vue de la discussion avec le CEO (#126) : fonctions pures qui décident de ce que montrent
// le bouton « Messages », le fil, les cartes de proposition et le champ de saisie. Les composants ne
// font qu'afficher ces décisions (texte brut : le texte du modèle n'est jamais interprété).

// --- Badge de non-lus ---------------------------------------------------------------------------------

const BADGE_CAP = 99;

export interface UnreadBadge {
  readonly visible: boolean;
  /** Dans la pastille (plafonné à « 99+ »). */
  readonly text: string;
  /** Pour la voix : le nombre exact. */
  readonly label: string;
}

export function unreadBadge(count: number): UnreadBadge {
  const unread = Math.floor(count);
  if (!(unread > 0)) return { visible: false, text: "", label: "" };
  return {
    visible: true,
    text: unread > BADGE_CAP ? `${BADGE_CAP}+` : String(unread),
    label: `${unread} ${unread === 1 ? "message non lu" : "messages non lus"}`,
  };
}

/** Nom accessible du bouton de la barre : « Messages », suivi des non-lus. */
export function messagesButtonLabel(count: number): string {
  const badge = unreadBadge(count);
  return badge.visible ? `Messages, ${badge.label}` : "Messages";
}

// --- Regroupement et dates ---------------------------------------------------------------------------

/** Deux messages du même auteur à plus de 5 minutes d'écart ne sont plus dans le même groupe. */
export const GROUP_GAP_MS = 5 * 60_000;

export interface MessageGroup {
  readonly key: Id;
  readonly author: ConversationMessage["author"];
  readonly authorLabel: string;
  readonly startedAt: number;
  readonly messages: readonly ConversationMessage[];
}

const AUTHOR_LABEL = { user: "Vous", ceo: "CEO" } as const;

/** Regroupe les messages consécutifs du même auteur, proches dans le temps. */
export function groupMessages(messages: readonly ConversationMessage[]): MessageGroup[] {
  const groups: { first: ConversationMessage; items: ConversationMessage[]; last: number }[] = [];
  for (const message of messages) {
    const current = groups.at(-1);
    if (
      current &&
      current.first.author === message.author &&
      message.createdAt - current.last <= GROUP_GAP_MS
    ) {
      current.items.push(message);
      current.last = message.createdAt;
    } else {
      groups.push({ first: message, items: [message], last: message.createdAt });
    }
  }
  return groups.map(({ first, items }) => ({
    key: first.id,
    author: first.author,
    authorLabel: AUTHOR_LABEL[first.author],
    startedAt: first.createdAt,
    messages: items,
  }));
}

function formatters(timeZone: string) {
  try {
    return {
      time: new Intl.DateTimeFormat("fr-FR", {
        timeZone,
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }),
      day: new Intl.DateTimeFormat("fr-FR", { timeZone, day: "numeric", month: "short" }),
      key: new Intl.DateTimeFormat("en-CA", { timeZone }),
    };
  } catch {
    return formatters("UTC");
  }
}

/** Heure du message (aujourd'hui) ou jour et heure, dans le fuseau de l'utilisateur. */
export function formatMessageTime(at: number, now: number, timeZone: string): string {
  const format = formatters(timeZone);
  const time = format.time.format(at);
  return format.key.format(at) === format.key.format(now)
    ? time
    : `${format.day.format(at)} ${time}`;
}

/** Texte de la bulle d'un message ; `null` pour une réponse du CEO réduite à sa carte de proposition. */
export function bubbleText(message: ConversationMessage): string | null {
  return message.content === "" ? null : message.content;
}

/** Mention sous une réponse du CEO dont la proposition n'était plus valable à l'enregistrement. */
export function lapsedProposalNote(state: CeoChatState, messageId: Id): string | null {
  return state.lapsedProposals.includes(messageId) ? "La proposition n'est plus valable." : null;
}

// --- Disponibilité et états de la fenêtre -------------------------------------------------------------

export interface AvailabilityBanner {
  readonly tone: "ok" | "waiting" | "blocked";
  readonly title: string;
  readonly detail: string | null;
}

export function availabilityBanner(availability: CeoChatAvailability): AvailabilityBanner {
  switch (availability) {
    case "available":
      return { tone: "ok", title: "Le CEO est disponible", detail: null };
    case "offline":
      return {
        tone: "waiting",
        title: "Ordinateur non relié",
        detail: "Le CEO répondra quand votre ordinateur sera relié.",
      };
    case "outdated":
      return {
        tone: "blocked",
        title: "CEO indisponible",
        detail: "Mettez à jour l'assistant pour discuter avec le CEO.",
      };
  }
}

export type ChatScreen = "loading" | "error" | "empty" | "conversation";

export function screenOf(state: CeoChatState): ChatScreen {
  if (state.load === "error") return "error";
  if (state.load === "idle" || state.load === "loading") return "loading";
  return state.messages.length === 0 && state.exchange === null ? "empty" : "conversation";
}

const WRITING_LABEL = "Le CEO écrit…";

export type ExchangeView =
  | { readonly kind: "typing"; readonly label: string }
  | { readonly kind: "streaming"; readonly text: string; readonly label: string }
  | { readonly kind: "queued"; readonly label: string }
  | {
      readonly kind: "failed";
      readonly message: string;
      /** Précision sous le message (Claude non connecté, #216). */
      readonly detail?: string;
      readonly retryLabel: string | null;
      /** Claude n'est pas connecté (#216) : le fil propose « Se connecter à Claude ». */
      readonly needsClaudeLogin: boolean;
    };

/** Ce que le fil ajoute après le dernier message pendant un échange. */
export function exchangeView(exchange: Exchange | null): ExchangeView | null {
  if (exchange === null) return null;
  switch (exchange.phase) {
    case "preparing":
      return { kind: "typing", label: WRITING_LABEL };
    case "writing":
      return exchange.text === ""
        ? { kind: "typing", label: WRITING_LABEL }
        : { kind: "streaming", text: exchange.text, label: WRITING_LABEL };
    case "queued":
      return { kind: "queued", label: "Le CEO répondra quand votre ordinateur sera relié." };
    case "failed":
      if (exchange.reason === "not_signed_in") {
        return {
          kind: "failed",
          message: "Claude n'est pas connecté sur cet ordinateur",
          detail: "Le CEO n'a pas pu lire votre message. Connectez Claude, puis renvoyez-le.",
          retryLabel: exchange.canRetry ? "Renvoyer le message" : null,
          needsClaudeLogin: true,
        };
      }
      return {
        kind: "failed",
        message: exchange.message,
        retryLabel: exchange.canRetry ? "Renvoyer" : null,
        needsClaudeLogin: false,
      };
  }
}

/** Le dernier message est celui de l'utilisateur et personne n'y répond (page rechargée, par exemple). */
export function needsResend(state: CeoChatState): boolean {
  return (
    state.exchange === null &&
    state.availability !== "outdated" &&
    state.messages.at(-1)?.author === "user"
  );
}

// --- Champ de saisie ----------------------------------------------------------------------------------

/** Le compteur n'apparaît qu'à l'approche de la limite. */
const COUNTER_FROM = 1_800;

export interface ComposerView {
  readonly disabled: boolean;
  readonly canSend: boolean;
  readonly overLimit: boolean;
  readonly placeholder: string;
  readonly counter: string | null;
}

export function composerView(input: {
  text: string;
  availability: CeoChatAvailability;
  exchange: Exchange | null;
}): ComposerView {
  const length = input.text.trim().length;
  const overLimit = length > MAX_USER_MESSAGE_LENGTH;
  const disabled = input.availability === "outdated";
  const busy = input.exchange !== null && input.exchange.phase !== "failed";
  const remaining = MAX_USER_MESSAGE_LENGTH - length;
  const counter =
    length < COUNTER_FROM
      ? null
      : overLimit
        ? `${-remaining} ${-remaining === 1 ? "caractère" : "caractères"} en trop`
        : `${remaining} ${remaining === 1 ? "caractère restant" : "caractères restants"}`;
  return {
    disabled,
    canSend: !disabled && !busy && !overLimit && length > 0,
    overLimit,
    placeholder: disabled
      ? "CEO indisponible"
      : input.availability === "offline"
        ? "Écrivez au CEO : votre message partira dès que l'ordinateur sera relié"
        : "Posez une question au CEO ou confiez-lui une idée",
    counter,
  };
}

// --- Cartes de proposition ----------------------------------------------------------------------------

export interface ProposalDirectory {
  officeName(officeId: Id): string | null;
  agentName(agentId: Id): string | null;
}

export interface ProposalCardView {
  /** Une tâche (seule modifiable), une routine ou un recrutement. */
  readonly kind: "task" | "routine" | "recruitment";
  /** « Tâche proposée », « Routine proposée » ou « Recrutement proposé ». */
  readonly kindLabel: string;
  readonly title: string;
  readonly description: string | null;
  readonly officeName: string;
  /** Agent chargé du travail ; `null` pour un recrutement (l'agent n'existe pas encore). */
  readonly agentName: string | null;
  readonly reason: string;
  readonly status: "pending" | "accepted" | "declined";
  readonly statusLabel: string | null;
  /** Planning lisible d'une routine (« Chaque lundi à 9:00 ») ; `null` pour une tâche. */
  readonly schedule: string | null;
  /** Les prochaines exécutions d'une routine en attente, dans son fuseau (au plus `PROPOSAL_PREVIEW_RUNS`). */
  readonly nextRuns: readonly string[];
  /** Tâche créée, pour le lien « Voir la tâche ». */
  readonly taskId: Id | null;
  /** Routine créée. */
  readonly routineId: Id | null;
  readonly busy: boolean;
  readonly createLabel: string;
  readonly declineLabel: string;
  readonly error: string | null;
  readonly actions: { readonly create: boolean; readonly edit: boolean; readonly decline: boolean };
}

const IDLE: ProposalProgress = { busy: false, error: null };

/** Nombre d'exécutions à venir montrées sur une carte « Routine proposée ». */
export const PROPOSAL_PREVIEW_RUNS = 3;

/**
 * La carte « Tâche proposée », « Routine proposée » ou « Recrutement proposé » d'un message du CEO ;
 * `null` s'il ne propose rien. `now` : les exécutions à venir d'une routine sont calculées par `nextOccurrences`, comme sur
 * le serveur, à partir de cet instant et dans le fuseau de la proposition.
 */
export function proposalCardView(
  message: ConversationMessage,
  progress: ProposalProgress | undefined,
  directory: ProposalDirectory,
  now: number,
): ProposalCardView | null {
  if (!message.proposal) return null;
  const { busy, declining = false, error } = progress ?? IDLE;
  const creating = busy && !declining;
  const open = message.proposal.decision.status === "pending" && !busy;
  if ("recruitment" in message.proposal) {
    const { recruitment, decision } = message.proposal;
    return {
      kind: "recruitment",
      kindLabel: "Recrutement proposé",
      title: recruitment.jobTitle,
      description: null,
      officeName: directory.officeName(recruitment.officeId) ?? "Bureau retiré",
      agentName: null,
      reason: recruitment.reason,
      status: decision.status,
      statusLabel:
        decision.status === "accepted"
          ? `Accepté : ${decision.agentName} a rejoint l'équipe`
          : decision.status === "declined"
            ? "Refusé"
            : null,
      schedule: null,
      nextRuns: [],
      taskId: null,
      routineId: null,
      busy,
      createLabel: creating ? "Recrutement…" : "Accepter",
      declineLabel: "Refuser",
      error,
      actions: { create: open, edit: false, decline: open },
    };
  }
  if ("routine" in message.proposal) {
    const { routine, decision } = message.proposal;
    return {
      kind: "routine",
      kindLabel: "Routine proposée",
      title: routine.title,
      description: routine.description,
      officeName: directory.officeName(routine.officeId) ?? "Bureau retiré",
      agentName: directory.agentName(routine.agentId) ?? "Agent retiré",
      reason: routine.reason,
      schedule: summarizeSchedule(routine.schedule, routine.timeZone),
      nextRuns:
        decision.status === "pending" && isValidTimeZone(routine.timeZone)
          ? nextOccurrences(
              {
                schedule: routine.schedule,
                timeZone: routine.timeZone,
                startsAt: now,
                endsAt: null,
              },
              now,
              PROPOSAL_PREVIEW_RUNS,
            ).map((at) => runLabel(at, routine.timeZone, now))
          : [],
      status: decision.status,
      statusLabel:
        decision.status === "accepted"
          ? "Routine créée"
          : decision.status === "declined"
            ? "Proposition refusée"
            : null,
      taskId: null,
      routineId: decision.status === "accepted" ? decision.routineId : null,
      busy,
      createLabel: creating ? "Création…" : "Créer la routine",
      declineLabel: "Non merci",
      error,
      actions: { create: open, edit: false, decline: open },
    };
  }
  const { task, decision } = message.proposal;
  return {
    kind: "task",
    kindLabel: "Tâche proposée",
    title: task.title,
    description: task.description,
    officeName: directory.officeName(task.officeId) ?? "Bureau retiré",
    agentName: directory.agentName(task.agentId) ?? "Agent retiré",
    reason: task.reason,
    status: decision.status,
    statusLabel:
      decision.status === "accepted"
        ? "Tâche créée"
        : decision.status === "declined"
          ? "Proposition refusée"
          : null,
    schedule: null,
    nextRuns: [],
    taskId: decision.status === "accepted" ? decision.taskId : null,
    routineId: null,
    busy,
    createLabel: creating ? "Création…" : "Créer la tâche",
    declineLabel: "Non merci",
    error,
    actions: { create: open, edit: open, decline: open },
  };
}

export interface ProposalDraft {
  readonly title: string;
  readonly description: string;
  readonly agentId: Id;
}

export type ProposalDraftErrors = Partial<Record<"title" | "agentId", string>>;

/**
 * Ce que « Modifier » change par rapport à la proposition : seuls les champs modifiés partent au
 * serveur. Changer d'agent change aussi le bureau (celui de l'agent) ; le serveur revalide tout.
 */
export function proposalCorrections(
  original: {
    readonly title: string;
    readonly description: string | null;
    readonly officeId: Id;
    readonly agentId: Id;
  },
  draft: ProposalDraft & { readonly officeId?: Id },
  team: readonly { readonly agentId: Id; readonly officeId: Id }[],
): { ok: true; value: ProposalCorrections } | { ok: false; errors: ProposalDraftErrors } {
  const errors: ProposalDraftErrors = {};
  const title = draft.title.trim();
  if (title === "") errors.title = "Donnez un titre à la tâche.";
  else if (title.length > MAX_CHAT_TITLE_LENGTH) {
    errors.title = `Le titre ne doit pas dépasser ${MAX_CHAT_TITLE_LENGTH} caractères.`;
  }
  const agent = team.find((member) => member.agentId === draft.agentId);
  if (!agent) errors.agentId = "Choisissez un agent de l'équipe.";
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const description = draft.description.trim();
  return {
    ok: true,
    value: {
      ...(title !== original.title && { title }),
      ...(description !== (original.description ?? "").trim() && { description }),
      ...(draft.agentId !== original.agentId && {
        agentId: draft.agentId,
        officeId: agent!.officeId,
      }),
    },
  };
}
