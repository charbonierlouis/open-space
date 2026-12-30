import { FORBIDDEN_TOOL_MESSAGE, type Id } from "@open-space/shared/domain";
import { applyToBrowsers, type BrowserBoard } from "../domain/browser-session";
import { applyToJournals, type JournalBoard } from "../domain/activity-journal";
import { applyToBoard, type LiveBoard } from "../domain/live-activity";
import { applyToAttempts, type AttemptBoard } from "../domain/task-attempts";
import { applyToPauses, type PauseBoard } from "../domain/task-pause";
import {
  EMPTY_PENDING,
  activeRequests,
  applyToPending,
  type PendingPermissions,
} from "../domain/pending-permissions";
import type { PermissionRequest, SessionEvent } from "../domain/session-events";
import type { Clock, SessionLink, ToolAutoAllowedCheck, ToolForbiddenCheck } from "./ports";

/** État observable du travail en direct (immuable : un nouvel objet à chaque changement). */
export interface LiveSessionsState {
  /** Ce que fait chaque agent en ce moment. */
  readonly activities: LiveBoard;
  /** Journal borné de chaque agent (conservé quand l'ordinateur est délié). */
  readonly journals: JournalBoard;
  /** Tentative en cours de chaque tâche, annoncée par l'ordinateur. */
  readonly attempts: AttemptBoard;
  /** Pause de chaque tâche (#423). */
  readonly pauses: PauseBoard;
  /** Navigateur piloté de chaque agent (image, journal des actions, état). */
  readonly browsers: BrowserBoard;
  /** Demandes d'autorisation en attente de réponse (non expirées), dans l'ordre d'arrivée. */
  readonly permissions: readonly PermissionRequest[];
  /** Plus proche échéance parmi les demandes en attente ; `null` sans demande. Sert à relire l'état à temps. */
  readonly nextExpiryAt: number | null;
}

const nextExpiry = (permissions: readonly PermissionRequest[]): number | null =>
  permissions.length === 0 ? null : Math.min(...permissions.map((p) => p.expiresAt));

/**
 * Magasin observable du travail en direct : l'activité de chaque agent et les demandes en attente.
 * `subscribe` / `getState` suivent le contrat d'un store externe (`getState` renvoie la même
 * référence tant que rien ne change). Les demandes expirées sont écartées à la lecture.
 */
export class LiveSessions {
  private activities: LiveBoard = {};
  private journals: JournalBoard = {};
  private attempts: AttemptBoard = {};
  private pauses: PauseBoard = {};
  private browsers: BrowserBoard = {};
  private pending: PendingPermissions = EMPTY_PENDING;
  private state: LiveSessionsState = {
    activities: {},
    journals: {},
    attempts: {},
    pauses: {},
    browsers: {},
    permissions: [],
    nextExpiryAt: null,
  };
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly link: SessionLink,
    private readonly clock: Clock,
    /** Outil interdit à l'agent (#69) ? Sans règle, toute demande est montrée. */
    private readonly forbids: ToolForbiddenCheck = () => false,
    /** Appel d'outil accordé automatiquement (#298) ? Relevé à l'arrivée de l'appel, pour la mention du fil. */
    private readonly autoAllowed: ToolAutoAllowedCheck = () => false,
  ) {}

  /** Se met à l'écoute du lien ; renvoie l'arrêt. */
  start(): () => void {
    return this.link.subscribe((event) => {
      // Défense en profondeur (#69) : un bridge qui n'applique pas la liste (v12 à v17) demande un
      // outil interdit ; le site refuse sans montrer la demande, quelle que soit la version.
      if (event.type === "permission_requested" && this.forbidsRequest(event.request)) {
        this.sendRefusal(event.request.requestId);
        return;
      }
      this.apply(event);
    });
  }

  /** Applique un événement : reçu du lien, ou né ici (message que l'utilisateur vient d'envoyer). */
  apply(event: SessionEvent): void {
    const now = this.clock.now();
    const activities = applyToBoard(this.activities, event, now);
    const journals = applyToJournals(this.journals, event, now, this.autoAllowed);
    const browsers = applyToBrowsers(this.browsers, event);
    const pending = applyToPending(this.pending, event);
    const attempts = applyToAttempts(this.attempts, event);
    const pauses = applyToPauses(this.pauses, event);
    if (
      attempts === this.attempts &&
      pauses === this.pauses &&
      activities === this.activities &&
      pending === this.pending &&
      journals === this.journals &&
      browsers === this.browsers
    )
      return;
    this.activities = activities;
    this.journals = journals;
    this.browsers = browsers;
    this.pending = pending;
    this.attempts = attempts;
    this.pauses = pauses;
    this.publish(true);
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** État courant ; une demande devenue expirée depuis la dernière lecture en est écartée. */
  getState(): LiveSessionsState {
    if (this.state.nextExpiryAt !== null && this.clock.now() >= this.state.nextExpiryAt) {
      this.publish(false);
    }
    return this.state;
  }

  /** Retire une demande localement (réponse envoyée) sans attendre `permission.resolved`. */
  forget(requestId: Id): void {
    const pending = applyToPending(this.pending, {
      type: "permission_resolved",
      requestId,
      agentId: "",
      taskId: "",
      outcome: "cancelled",
    });
    if (pending === this.pending) return;
    this.pending = pending;
    this.publish(true);
  }

  /** La demande en attente `requestId` porte-t-elle sur un outil interdit à son agent (règle du moment) ? */
  isForbiddenRequest(requestId: Id): boolean {
    const request = this.pending.find((known) => known.requestId === requestId);
    return request !== undefined && this.forbidsRequest(request);
  }

  /**
   * Rejoue le refus sur les demandes en attente : à appeler quand la règle change (agents chargés ou
   * modifiés). Une demande montrée avant que la règle connaisse l'agent est refusée et retirée ; si le
   * refus ne part pas (lien perdu), elle reste.
   */
  refuseForbiddenPending(): void {
    for (const request of this.pending) {
      if (this.forbidsRequest(request) && this.sendRefusal(request.requestId)) {
        this.forget(request.requestId);
      }
    }
  }

  private forbidsRequest(request: PermissionRequest): boolean {
    return this.forbids(request.agentId, request.tool);
  }

  /** Envoie le refus définitif d'un outil interdit ; `false` si le lien est perdu. */
  sendRefusal(requestId: Id): boolean {
    return this.link.send({
      type: "AnswerPermission",
      requestId,
      allow: false,
      message: FORBIDDEN_TOOL_MESSAGE,
    });
  }

  private publish(notify: boolean): void {
    const permissions = activeRequests(this.pending, this.clock.now());
    this.state = {
      activities: this.activities,
      journals: this.journals,
      attempts: this.attempts,
      pauses: this.pauses,
      browsers: this.browsers,
      permissions,
      nextExpiryAt: nextExpiry(permissions),
    };
    if (notify) for (const listener of [...this.listeners]) listener();
  }
}
