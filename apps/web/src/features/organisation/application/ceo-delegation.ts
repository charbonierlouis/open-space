import { MAX_CEO_REFORMULATED_PROMPT_LENGTH } from "@open-space/shared/domain";
import type { Id } from "@open-space/shared/domain";
import { USER_CHOICE_REASON, type CeoAssignDecision } from "../domain/ceo-decision";
import type { CeoTeamMember } from "../domain/ceo-team";
import { err, type Result } from "../domain/result";
import type { TaskView } from "../domain/task";
import type { CeoDecisionLink, CeoNotice, CeoTaskBrief } from "./ceo-decision-link";
import type { OrganisationApi, OrganisationApiFailure } from "./organisation-api";
import { OPEN_GATE, type DispatchGate } from "./task-execution";
import type { IdGenerator } from "./ports";

/** Pourquoi la décision n'a pas abouti : raison du bridge, ou panne côté navigateur. */
export type CeoFailureKind =
  | "invalid_request"
  | "ceo_busy"
  | "invalid_decision"
  | "timeout"
  | "execution_error"
  /** Claude n'est pas connecté sur l'ordinateur relié (#216) : « Se connecter à Claude ». */
  | "not_signed_in"
  /** L'ordinateur n'est pas relié (ou la liaison est perdue en cours de décision). */
  | "not_linked"
  /** L'équipe n'a pas pu être lue : rien n'est parti. */
  | "team_unavailable";

/** Où en est la décision du CEO pour une tâche (une entrée par tâche). */
export type CeoRequestEntry =
  /** En attente de son tour : une seule décision à la fois. */
  | {
      readonly phase: "queued";
      readonly taskId: Id;
      readonly brief: CeoTaskBrief;
      /** La limite d'utilisation de Claude est atteinte : la demande repart seule à la reprise (#15). */
      readonly paused?: true;
    }
  | { readonly phase: "thinking"; readonly taskId: Id; readonly brief: CeoTaskBrief }
  /** Le CEO propose un agent ; `error` : refus du serveur à la dernière tentative d'acceptation. */
  | {
      readonly phase: "proposal";
      readonly taskId: Id;
      readonly brief: CeoTaskBrief;
      readonly decision: CeoAssignDecision;
      readonly team: readonly CeoTeamMember[];
      readonly error: string | null;
    }
  | {
      readonly phase: "assigning";
      readonly taskId: Id;
      readonly brief: CeoTaskBrief;
      readonly decision: CeoAssignDecision;
      readonly team: readonly CeoTeamMember[];
    }
  /** Personne n'a le profil : embaucher un `suggestedRole`. */
  | {
      readonly phase: "hire";
      readonly taskId: Id;
      readonly brief: CeoTaskBrief;
      readonly suggestedRole: string;
      readonly reason: string;
    }
  | {
      readonly phase: "failed";
      readonly taskId: Id;
      readonly brief: CeoTaskBrief;
      readonly failure: CeoFailureKind;
    }
  /** La tâche est confiée ; `auto` : sans confirmation (réglage « Laisser le CEO confier directement »). */
  | {
      readonly phase: "assigned";
      readonly taskId: Id;
      readonly brief: CeoTaskBrief;
      readonly agentId: Id;
      readonly auto: boolean;
    };

/** Une demande vient d'aboutir : la réponse du CEO (ou son échec), ou la tâche confiée. */
export type CeoOutcome =
  | {
      readonly type: "answered";
      readonly entry: Extract<CeoRequestEntry, { phase: "proposal" | "hire" | "failed" }>;
    }
  | { readonly type: "assigned"; readonly entry: Extract<CeoRequestEntry, { phase: "assigned" }> };

export interface CeoDelegationState {
  readonly requests: Readonly<Record<Id, CeoRequestEntry>>;
}

/** Refus d'une affectation : message affichable tel quel. */
export interface CeoAssignFailure {
  readonly message: string;
}

const UNAVAILABLE_MESSAGE = "Le serveur ne répond pas. Réessayez dans un instant.";

function describe(failure: OrganisationApiFailure): string {
  return failure.kind === "rejected" ? failure.message : UNAVAILABLE_MESSAGE;
}

/**
 * Cas d'usage (navigateur) : la répartition d'une tâche par le CEO. Le bridge ne fait que proposer
 * (une décision à la fois, `ceo_busy` sinon) : ici, la file des demandes, le suivi de chacune
 * (événements diffusés à tous les onglets, donc filtrés par `requestId`), puis l'affectation par le
 * serveur après confirmation (ou tout de suite si `autoAssign`). Le serveur valide la décision dans
 * tous les cas.
 */
export class CeoDelegation {
  private state: CeoDelegationState = { requests: {} };
  private readonly listeners = new Set<() => void>();
  private readonly outcomeListeners = new Set<(outcome: CeoOutcome) => void>();
  private readonly queue: Id[] = [];
  /** Équipe envoyée avec chaque demande en cours : la proposition la garde (nom, rôle, bureau). */
  private readonly teams = new Map<string, readonly CeoTeamMember[]>();
  /**
   * Décision en cours côté bridge (`requestId` : connu une fois la demande envoyée). L'objet sert de
   * jeton : seule la demande qui l'a posé peut le libérer (`release`).
   */
  private active: { taskId: Id; requestId: string | null } | null = null;

  constructor(
    private readonly deps: {
      api: Pick<OrganisationApi, "listCeoTeam" | "assignTaskFromCeo">;
      link: CeoDecisionLink;
      ids: IdGenerator;
      /** Réglage d'entreprise « Laisser le CEO confier directement » (lu à chaque décision). */
      autoAssign: () => boolean;
      /** Une tâche vient d'être confiée (le serveur a changé son bureau) : relire, répartir. */
      onAssigned: (task: TaskView) => void;
      /** Pause de l'utilisation de Claude (#15) : fermée, aucune décision ne part (la demande attend). */
      gate?: DispatchGate;
      /** Modèle du CEO ; vide : modèle par défaut du compte. */
      model?: () => string;
    },
  ) {}

  /** Commence à écouter le bridge ; renvoie l'arrêt. */
  start(): () => void {
    return this.deps.link.subscribe((notice) => this.onNotice(notice));
  }

  getState(): CeoDelegationState {
    return this.state;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Écoute les résultats (réponse du CEO, échec, tâche confiée) : pour les annoncer à l'utilisateur. */
  onOutcome(listener: (outcome: CeoOutcome) => void): () => void {
    this.outcomeListeners.add(listener);
    return () => {
      this.outcomeListeners.delete(listener);
    };
  }

  /**
   * Demande au CEO de décider. Sans effet si la tâche est déjà en file, en réflexion ou en cours
   * d'affectation ; sinon (aussi après un échec ou une proposition) repart d'une nouvelle demande.
   */
  request(brief: CeoTaskBrief): void {
    const current = this.state.requests[brief.id];
    if (
      current &&
      (current.phase === "queued" || current.phase === "thinking" || current.phase === "assigning")
    ) {
      return;
    }
    this.set({ phase: "queued", taskId: brief.id, brief });
    this.queue.push(brief.id);
    this.pump();
  }

  /** Accepte la proposition ; `reformulatedPrompt` : consigne modifiée (vide : sans reformulation). */
  async accept(
    taskId: Id,
    reformulatedPrompt?: string,
  ): Promise<Result<TaskView, CeoAssignFailure>> {
    return this.acceptProposal(taskId, reformulatedPrompt, false);
  }

  /** Confie la tâche à l'agent choisi par l'utilisateur (la trace le dit). */
  async chooseOther(taskId: Id, agentId: Id): Promise<Result<TaskView, CeoAssignFailure>> {
    const before = this.state.requests[taskId];
    const busy = before?.phase === "assigning" || before?.phase === "thinking";
    if (busy) return err({ message: "Le CEO est en train de décider pour cette tâche." });
    const result = await this.deps.api.assignTaskFromCeo(taskId, {
      agentId,
      reason: USER_CHOICE_REASON,
      source: "user",
    });
    if (!result.ok) return err({ message: describe(result.error) });
    if (before) {
      this.assigned({ phase: "assigned", taskId, brief: before.brief, agentId, auto: false });
    }
    this.deps.onAssigned(result.value);
    return result;
  }

  /** L'équipe, pour le choix manuel d'un agent. */
  team() {
    return this.deps.api.listCeoTeam();
  }

  /** Oublie la demande (ou l'annule si elle attend encore son tour). */
  dismiss(taskId: Id): void {
    if (!(taskId in this.state.requests)) return;
    const requests = { ...this.state.requests };
    delete requests[taskId];
    this.state = { requests };
    const waiting = this.queue.indexOf(taskId);
    if (waiting !== -1) this.queue.splice(waiting, 1);
    this.emit();
  }

  private async acceptProposal(
    taskId: Id,
    edited: string | undefined,
    auto: boolean,
  ): Promise<Result<TaskView, CeoAssignFailure>> {
    const entry = this.state.requests[taskId];
    if (entry?.phase !== "proposal") return err({ message: "Aucune proposition à accepter." });
    const prompt = (edited ?? entry.decision.reformulatedPrompt ?? "").trim();
    if (prompt.length > MAX_CEO_REFORMULATED_PROMPT_LENGTH) {
      return this.refuse(
        entry,
        `La consigne ne doit pas dépasser ${MAX_CEO_REFORMULATED_PROMPT_LENGTH} caractères.`,
      );
    }
    this.set({
      phase: "assigning",
      taskId,
      brief: entry.brief,
      decision: entry.decision,
      team: entry.team,
    });
    const result = await this.deps.api.assignTaskFromCeo(taskId, {
      agentId: entry.decision.agentId,
      reason: entry.decision.reason,
      ...(prompt === "" ? {} : { reformulatedPrompt: prompt }),
    });
    if (!result.ok) return this.refuse(entry, describe(result.error));
    this.assigned({
      phase: "assigned",
      taskId,
      brief: entry.brief,
      agentId: entry.decision.agentId,
      auto,
    });
    this.deps.onAssigned(result.value);
    return result;
  }

  /** La proposition reste à confirmer, avec le message du refus. */
  private refuse(
    entry: Extract<CeoRequestEntry, { phase: "proposal" }>,
    message: string,
  ): Result<never, CeoAssignFailure> {
    this.set({ ...entry, error: message });
    return err({ message });
  }

  /** La pause de l'utilisation est levée : les demandes en attente repartent, sans identifiant consommé. */
  resume(): void {
    this.pump();
  }

  private pump(): void {
    while (this.active === null && this.queue.length > 0) {
      if ((this.deps.gate ?? OPEN_GATE).isPaused()) return this.markPaused();
      this.clearPaused();
      const taskId = this.queue.shift() as Id;
      const entry = this.state.requests[taskId];
      if (entry?.phase !== "queued") continue;
      const turn = { taskId, requestId: null };
      this.active = turn;
      void this.launch(entry.brief, turn);
    }
  }

  /** Les demandes en file affichent « en pause » ; elles restent dans l'ordre. */
  private markPaused(): void {
    for (const taskId of this.queue) {
      const entry = this.state.requests[taskId];
      if (entry?.phase === "queued" && !entry.paused) this.set({ ...entry, paused: true });
    }
  }

  private clearPaused(): void {
    for (const taskId of this.queue) {
      const entry = this.state.requests[taskId];
      if (entry?.phase === "queued" && entry.paused) {
        this.set({ phase: "queued", taskId: entry.taskId, brief: entry.brief });
      }
    }
  }

  private async launch(
    brief: CeoTaskBrief,
    turn: { taskId: Id; requestId: string | null },
  ): Promise<void> {
    const team = await this.deps.api.listCeoTeam();
    // Annulée (« Fermer ») pendant la lecture de l'équipe : rien ne part.
    if (this.state.requests[brief.id]?.phase !== "queued") return this.release(turn);
    if (!team.ok) return this.fail(brief, "team_unavailable", turn);
    const requestId = this.deps.ids.newId();
    turn.requestId = requestId;
    this.teams.set(requestId, team.value);
    this.set({ phase: "thinking", taskId: brief.id, brief });
    const sent = this.deps.link.decide({
      requestId,
      task: brief,
      team: team.value,
      model: this.deps.model?.() ?? "",
    });
    if (!sent) {
      this.teams.delete(requestId);
      this.fail(brief, "not_linked", turn);
    }
  }

  /**
   * La décision `turn` est finie (ou abandonnée) : la suivante peut partir. Sans effet si ce n'est
   * plus la demande active (liaison perdue entre-temps, autre demande déjà partie).
   */
  private release(turn: { taskId: Id; requestId: string | null }): void {
    if (this.active === turn) this.active = null;
    this.pump();
  }

  private fail(
    brief: CeoTaskBrief,
    failure: CeoFailureKind,
    turn: { taskId: Id; requestId: string | null },
  ): void {
    this.answer({ phase: "failed", taskId: brief.id, brief, failure });
    this.release(turn);
  }

  private onNotice(notice: CeoNotice): void {
    if (notice.type === "unlinked") return this.onUnlinked();
    const active = this.active;
    // Diffusé à tous les onglets : seul le `requestId` de NOTRE demande en cours compte ; le reste
    // (autre onglet, doublon d'une demande déjà réglée) est ignoré.
    if (!active || active.requestId !== notice.requestId || active.taskId !== notice.taskId) return;
    const entry = this.state.requests[notice.taskId];
    if (notice.type === "thinking") {
      if (entry?.phase === "queued") this.set({ ...entry, phase: "thinking" });
      return;
    }
    this.active = null;
    const team = this.teams.get(notice.requestId) ?? [];
    this.teams.delete(notice.requestId);
    if (entry?.phase === "thinking") {
      if (notice.type === "failed") {
        this.answer({
          phase: "failed",
          taskId: entry.taskId,
          brief: entry.brief,
          failure: notice.reason,
        });
      } else if (notice.decision.kind === "hire") {
        this.answer({
          phase: "hire",
          taskId: entry.taskId,
          brief: entry.brief,
          suggestedRole: notice.decision.suggestedRole,
          reason: notice.decision.reason,
        });
      } else {
        this.answer({
          phase: "proposal",
          taskId: entry.taskId,
          brief: entry.brief,
          decision: notice.decision,
          team,
          error: null,
        });
        if (this.deps.autoAssign()) void this.acceptProposal(entry.taskId, undefined, true);
      }
    }
    this.pump();
  }

  /** Liaison perdue : la décision en cours est perdue (le bridge n'en garde rien), la file aussi. */
  private onUnlinked(): void {
    this.queue.length = 0;
    this.active = null;
    this.teams.clear();
    for (const entry of Object.values(this.state.requests)) {
      if (entry.phase === "queued" || entry.phase === "thinking") {
        this.answer({
          phase: "failed",
          taskId: entry.taskId,
          brief: entry.brief,
          failure: "not_linked",
        });
      }
    }
  }

  private answer(entry: Extract<CeoOutcome, { type: "answered" }>["entry"]): void {
    this.set(entry);
    for (const listener of [...this.outcomeListeners]) listener({ type: "answered", entry });
  }

  private assigned(entry: Extract<CeoOutcome, { type: "assigned" }>["entry"]): void {
    this.set(entry);
    for (const listener of [...this.outcomeListeners]) listener({ type: "assigned", entry });
  }

  private set(entry: CeoRequestEntry): void {
    this.state = { requests: { ...this.state.requests, [entry.taskId]: entry } };
    this.emit();
  }

  private emit(): void {
    for (const listener of [...this.listeners]) listener();
  }
}
