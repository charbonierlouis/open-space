import {
  MAX_CEO_CHAT_COMMAND_BYTES,
  MAX_CEO_DELTA_LENGTH,
  CEO_CHAT_FAILURE_REASONS,
  CEO_REQUEST_ID_PATTERN,
  CEO_CHAT_TIME_ZONE_PATTERN,
  CEO_ROUTINE_DAY_OF_MONTH_MAX,
  CEO_ROUTINE_DAY_OF_MONTH_MIN,
  CEO_ROUTINE_HOUR_MAX,
  CEO_ROUTINE_HOUR_MIN,
  CEO_ROUTINE_MINUTE_MAX,
  CEO_ROUTINE_MINUTE_MIN,
  CEO_ROUTINE_WEEKDAY_MAX,
  CEO_ROUTINE_WEEKDAY_MIN,
  CEO_RECRUITMENT_PROPOSAL_PROTOCOL_VERSION,
  CEO_ROUTINE_PROPOSAL_PROTOCOL_VERSION,
  MAX_CEO_ROUTINE_WEEKDAYS,
  MIN_CEO_ROUTINE_WEEKDAYS,
  MAX_CEO_PROPOSAL_DESCRIPTION_LENGTH,
  MAX_CEO_PROPOSAL_TITLE_LENGTH,
  MAX_CEO_REASON_LENGTH,
  MAX_CEO_REPLY_LENGTH,
  type CeoChatFailureReason,
  type CeoProposal,
  type CeoRecruitmentProposal,
  type CeoRoutineSchedule,
  type CeoRoutineTime,
  type CeoTaskProposal,
} from "@open-space/shared/domain";
import type { CeoChatLink, CeoChatNotice } from "../application/ceo-chat-link";
import type { ChatRequest } from "../domain/ceo-chat";
import type { ChannelLike, ChannelMessage } from "./bridge-task-execution-link";

/** Taille de la commande `ceo.message` en octets UTF-8, telle que le bridge la mesure (type compris). */
export const chatCommandBytes = (request: ChatRequest): number =>
  new TextEncoder().encode(JSON.stringify({ type: "ceo.message", ...request })).length;

const MAX_ID_LENGTH = 200;
const MAX_MESSAGE_LENGTH = 500;
/** Demandes suivies en même temps : une seule en pratique, la borne protège la mémoire. */
const MAX_TRACKED_REQUESTS = 8;
const FAILURE_REASONS: ReadonlySet<string> = new Set(CEO_CHAT_FAILURE_REASONS);
const UNREADABLE_REPLY = "Réponse du CEO illisible.";

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const id = (value: unknown): string | null =>
  typeof value === "string" && value.length > 0 && value.length <= MAX_ID_LENGTH ? value : null;
const requestId = (value: unknown): string | null =>
  typeof value === "string" && CEO_REQUEST_ID_PATTERN.test(value) ? value : null;

/** Texte dans la borne après rognage (`allowEmpty` : le vide est lu comme `""`), sinon `null`. */
function boundedText(value: unknown, max: number, allowEmpty = false): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return (allowEmpty || text.length > 0) && text.length <= max ? text : null;
}

const isBoundedInteger = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;

function toTime(value: unknown): CeoRoutineTime | null {
  if (!isObject(value)) return null;
  const { hour, minute } = value;
  return isBoundedInteger(hour, CEO_ROUTINE_HOUR_MIN, CEO_ROUTINE_HOUR_MAX) &&
    isBoundedInteger(minute, CEO_ROUTINE_MINUTE_MIN, CEO_ROUTINE_MINUTE_MAX)
    ? { hour, minute }
    : null;
}

/** Planning proposé : daily, weekly ou monthly seulement, aux bornes du contrat ; `null` sinon. */
function toSchedule(value: unknown): CeoRoutineSchedule | null {
  if (!isObject(value)) return null;
  const time = toTime(value.time);
  if (time === null) return null;
  switch (value.kind) {
    case "daily":
      return { kind: "daily", time };
    case "weekly": {
      const { days } = value;
      return Array.isArray(days) &&
        days.length >= MIN_CEO_ROUTINE_WEEKDAYS &&
        days.length <= MAX_CEO_ROUTINE_WEEKDAYS &&
        days.every((day) => isBoundedInteger(day, CEO_ROUTINE_WEEKDAY_MIN, CEO_ROUTINE_WEEKDAY_MAX))
        ? { kind: "weekly", days: [...days], time }
        : null;
    }
    case "monthly":
      return isBoundedInteger(
        value.dayOfMonth,
        CEO_ROUTINE_DAY_OF_MONTH_MIN,
        CEO_ROUTINE_DAY_OF_MONTH_MAX,
      )
        ? { kind: "monthly", dayOfMonth: value.dayOfMonth, time }
        : null;
    default:
      return null;
  }
}

/**
 * Proposition du bridge (DTO non fiable) → proposition du domaine ; `null` si elle est hors forme ou
 * hors bornes. Le texte vient du modèle : borné ici, affiché en texte brut, revalidé par le serveur.
 * Une routine (`kind: "routine"`) porte en plus un planning et un fuseau ; un recrutement
 * (`kind: "recruitment"`) porte un profil ; toute autre valeur est refusée, une tâche n'a pas de `kind`.
 */
function toProposal(value: unknown): CeoProposal | null {
  if (!isObject(value)) return null;
  if (value.kind === "routine") return toRoutineProposal(value);
  if (value.kind === "recruitment") return toRecruitmentProposal(value);
  if (value.kind !== undefined) return null;
  return toTaskProposal(value);
}

function toRecruitmentProposal(value: Record<string, unknown>): CeoRecruitmentProposal | null {
  const profileId = id(value.profileId);
  const officeId = id(value.officeId);
  const reason = boundedText(value.reason, MAX_CEO_REASON_LENGTH);
  if (profileId === null || officeId === null || reason === null) return null;
  return { kind: "recruitment", profileId, officeId, reason };
}

/** Champs communs à une tâche et à une routine proposées (titre, consigne, bureau, agent, raison). */
function toTaskProposal(value: Record<string, unknown>): CeoTaskProposal | null {
  const title = boundedText(value.title, MAX_CEO_PROPOSAL_TITLE_LENGTH);
  const reason = boundedText(value.reason, MAX_CEO_REASON_LENGTH);
  const officeId = id(value.officeId);
  const agentId = id(value.agentId);
  if (title === null || reason === null || officeId === null || agentId === null) return null;
  const raw = value.description;
  if (raw !== undefined && raw !== null && typeof raw !== "string") return null;
  const description = typeof raw === "string" ? raw.trim() : "";
  if (description.length > MAX_CEO_PROPOSAL_DESCRIPTION_LENGTH) return null;
  return description === ""
    ? { title, officeId, agentId, reason }
    : { title, description, officeId, agentId, reason };
}

function toRoutineProposal(value: Record<string, unknown>): CeoProposal | null {
  const task = toTaskProposal(value);
  const schedule = toSchedule(value.schedule);
  const { timeZone } = value;
  if (
    task === null ||
    schedule === null ||
    typeof timeZone !== "string" ||
    !CEO_CHAT_TIME_ZONE_PATTERN.test(timeZone)
  ) {
    return null;
  }
  return { kind: "routine", ...task, schedule, timeZone };
}

const unreadable = (request: string): CeoChatNotice => ({
  type: "failed",
  requestId: request,
  reason: "execution_error",
  message: UNREADABLE_REPLY,
});

/**
 * Message du bridge (DTO) → notice ; `null` si illisible ou sans rapport avec la discussion. Une fin de
 * réponse hors schéma devient un échec `execution_error` (le message de l'utilisateur reste à renvoyer).
 */
export function toChatNotice(m: ChannelMessage): CeoChatNotice | null {
  if (
    m.type !== "ceo.delta" &&
    m.type !== "ceo.proposal" &&
    m.type !== "ceo.done" &&
    m.type !== "ceo.chat_failed"
  ) {
    return null;
  }
  const request = requestId(m.requestId);
  if (request === null) return null;
  switch (m.type) {
    case "ceo.delta":
      return typeof m.seq === "number" &&
        Number.isSafeInteger(m.seq) &&
        m.seq >= 0 &&
        typeof m.text === "string" &&
        m.text.length <= MAX_CEO_DELTA_LENGTH
        ? { type: "delta", requestId: request, seq: m.seq, text: m.text }
        : null;
    case "ceo.proposal": {
      const proposal = toProposal(m.proposal);
      return proposal ? { type: "proposal", requestId: request, proposal } : null;
    }
    case "ceo.done": {
      const text = boundedText(m.text, MAX_CEO_REPLY_LENGTH, true);
      const proposal =
        m.proposal === undefined || m.proposal === null ? null : toProposal(m.proposal);
      if (text === null || typeof m.truncated !== "boolean") return unreadable(request);
      if (proposal === null && m.proposal !== undefined && m.proposal !== null) {
        return unreadable(request);
      }
      // Contrat : `text` n'est vide que si la réponse porte une proposition.
      if (text === "" && proposal === null) return unreadable(request);
      return { type: "done", requestId: request, text, truncated: m.truncated, proposal };
    }
    case "ceo.chat_failed": {
      const known = typeof m.reason === "string" && FAILURE_REASONS.has(m.reason);
      return {
        type: "failed",
        requestId: request,
        reason: known ? (m.reason as CeoChatFailureReason) : "execution_error",
        message: typeof m.message === "string" ? m.message.slice(0, MAX_MESSAGE_LENGTH) : "",
      };
    }
  }
}

/** Avant la v31 : ni profils recrutables, ni places des bureaux. */
function withoutRecruitment(request: ChatRequest, version: number): ChatRequest {
  if (version >= CEO_RECRUITMENT_PROPOSAL_PROTOCOL_VERSION) return request;
  const context = { ...request.context };
  delete context.recruitableProfiles;
  context.offices = context.offices.map(({ officeId, name, project }) => ({
    officeId,
    name,
    project,
  }));
  return { ...request, context };
}

/** Avant la v30, les traces d'historique perdent `kind` (le reste est intact). */
function withoutRoutineKind(request: ChatRequest, version: number): ChatRequest {
  if (version >= CEO_ROUTINE_PROPOSAL_PROTOCOL_VERSION) return request;
  if (!request.history.some((turn) => turn.proposal?.kind !== undefined)) return request;
  return {
    ...request,
    history: request.history.map(({ proposal, ...turn }) => {
      if (!proposal) return turn;
      const { title, agentId, outcome } = proposal;
      return { ...turn, proposal: { title, agentId, outcome } };
    }),
  };
}

/** Suivi d'une demande envoyée : dernier morceau reçu et proposition déjà transmise. */
interface Tracking {
  lastSeq: number;
  proposed: boolean;
}

/**
 * Couche anti-corruption : la discussion avec le CEO, vue à travers le canal vers le bridge. Les
 * événements sont revalidés (le bridge est de confiance, pas ce qui peut arriver sur la connexion) et
 * dédoublonnés : seuls ceux d'une demande envoyée d'ici, morceaux dans l'ordre (`seq`), une proposition,
 * une fin. Rien de rejoué ne passe (une réponse ne se rejoue jamais).
 */
export class BridgeCeoChatLink implements CeoChatLink {
  private readonly tracked = new Map<string, Tracking>();
  private readonly listeners = new Set<(notice: CeoChatNotice) => void>();
  private unsubscribe: (() => void) | null = null;

  /**
   * `negotiatedVersion` : version du protocole négociée avec le bridge (`null` hors connexion). La
   * trace d'une routine dans l'historique (`kind`) n'est envoyée qu'à partir de la v30, les
   * profils recrutables et les places des bureaux qu'à partir de la v31.
   */
  constructor(
    private readonly channel: ChannelLike,
    private readonly negotiatedVersion: () => number | null = () => null,
  ) {}

  subscribe(listener: (notice: CeoChatNotice) => void): () => void {
    this.listeners.add(listener);
    this.unsubscribe ??= this.channel.subscribe((signal) => {
      if (signal.type === "unlinked") {
        this.tracked.clear();
        this.emit({ type: "unlinked" });
        return;
      }
      if (signal.replayed) return;
      const notice = toChatNotice(signal.message);
      if (notice && notice.type !== "unlinked") this.accept(notice);
    });
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) {
        this.unsubscribe?.();
        this.unsubscribe = null;
      }
    };
  }

  /** Le bridge ferme la connexion au-delà de `MAX_CEO_CHAT_COMMAND_BYTES` : la requête doit y tenir. */
  fits(request: ChatRequest): boolean {
    return chatCommandBytes(request) <= MAX_CEO_CHAT_COMMAND_BYTES;
  }

  send(request: ChatRequest): boolean {
    const sent = this.channel.post({ type: "ceo.message", ...this.forBridge(request) });
    if (!sent) return false;
    this.tracked.set(request.requestId, { lastSeq: -1, proposed: false });
    const oldest = this.tracked.keys().next().value;
    if (this.tracked.size > MAX_TRACKED_REQUESTS && oldest !== undefined) {
      this.tracked.delete(oldest);
    }
    return true;
  }

  /** La requête telle que ce bridge la connaît : ce qui est plus récent que lui est retiré. */
  private forBridge(request: ChatRequest): ChatRequest {
    const version = this.negotiatedVersion() ?? 0;
    return withoutRoutineKind(withoutRecruitment(request, version), version);
  }

  cancel(requestId: string): boolean {
    return this.channel.post({ type: "ceo.chat_cancel", requestId });
  }

  private accept(notice: Exclude<CeoChatNotice, { type: "unlinked" }>): void {
    const tracking = this.tracked.get(notice.requestId);
    if (!tracking) return;
    switch (notice.type) {
      case "delta":
        if (notice.seq !== tracking.lastSeq + 1) return;
        tracking.lastSeq = notice.seq;
        break;
      case "proposal":
        if (tracking.proposed) return;
        tracking.proposed = true;
        break;
      case "done":
      case "failed":
        this.tracked.delete(notice.requestId);
        break;
    }
    this.emit(notice);
  }

  private emit(notice: CeoChatNotice): void {
    for (const listener of [...this.listeners]) listener(notice);
  }
}
