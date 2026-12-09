import type {
  BrowserActionKind,
  BrowserActionOutcome,
  BrowserSensitiveReason,
  BrowserSessionState,
  Id,
} from "@open-space/shared/domain";

/** Nombre d'entrées conservées (et rejouées à qui commence à regarder). */
export const MAX_JOURNAL_ENTRIES = 50;

/** Entrée du journal des actions, en termes du domaine (jamais la valeur saisie). */
export interface BrowserJournalEntry {
  actionId: Id;
  kind: BrowserActionKind;
  target?: string;
  url: string;
  outcome: BrowserActionOutcome;
  sensitive?: BrowserSensitiveReason;
  typedLength?: number;
  requestId?: Id;
  message?: string;
  timestamp: number;
}

/**
 * Session de navigation d'un agent, pour la durée d'une tâche. Agrégat : porte la machine à états
 * (`idle` → `starting` → `active` ⇄ `taken_over` ; `stopped` ne repart plus ; la fin de la tâche la clôt
 * définitivement), le journal borné des actions et les demandes d'accord en attente.
 */
export class BrowserSession {
  readonly agentId: Id;
  readonly taskId: Id;
  private current: BrowserSessionState = "idle";
  private currentUrl: string | undefined;
  private isEnded = false;
  private actionCount = 0;
  private readonly entries: BrowserJournalEntry[] = [];
  private readonly pending: Id[] = [];

  constructor(init: { agentId: Id; taskId: Id }) {
    this.agentId = init.agentId;
    this.taskId = init.taskId;
  }

  get state(): BrowserSessionState {
    return this.current;
  }

  /** URL affichable de la page courante (`active`). */
  get url(): string | undefined {
    return this.currentUrl;
  }

  /** La tâche est terminée : plus aucune action ni lancement. */
  get ended(): boolean {
    return this.isEnded;
  }

  /** Démarre le lancement ; `false` si le navigateur est déjà lancé, arrêté ou la session close. */
  beginLaunch(): boolean {
    if (this.isEnded || this.current !== "idle") return false;
    this.current = "starting";
    return true;
  }

  /** Fin d'un lancement réussi (`starting` → `active`). */
  markActive(url: string): boolean {
    if (this.current !== "starting") return false;
    this.current = "active";
    this.currentUrl = url;
    return true;
  }

  /** Lancement raté : retour à `idle` (un nouvel essai est possible). */
  launchFailed(): void {
    if (this.current === "starting") this.current = "idle";
  }

  navigatedTo(url: string): void {
    if (this.current === "active") this.currentUrl = url;
  }

  /** Le navigateur a disparu sans qu'on l'ait demandé : retour à `idle`, relance possible. */
  connectionLost(): boolean {
    if (this.current !== "active") return false;
    this.current = "idle";
    this.currentUrl = undefined;
    return true;
  }

  /** « Prendre la main » : `active` → `taken_over` ; `false` depuis tout autre état. L'URL est conservée. */
  takeOver(): boolean {
    if (this.current !== "active") return false;
    this.current = "taken_over";
    return true;
  }

  /** « Rendre la main » : `taken_over` → `active` ; `false` depuis tout autre état. */
  resume(): boolean {
    if (this.current !== "taken_over") return false;
    this.current = "active";
    return true;
  }

  /** « Arrêter » : `false` si déjà arrêtée ou close. L'état reste `stopped` jusqu'à la fin de la tâche. */
  stop(): boolean {
    if (this.isEnded || this.current === "stopped") return false;
    this.current = "stopped";
    this.currentUrl = undefined;
    return true;
  }

  /** Fin de la tâche : contexte détruit, état `idle` définitif. Renvoie l'état d'avant. */
  end(): BrowserSessionState {
    const previous = this.current;
    this.isEnded = true;
    this.current = "idle";
    this.currentUrl = undefined;
    return previous;
  }

  /** Identifiant d'action, unique dans la session. */
  nextActionId(): Id {
    this.actionCount += 1;
    return `act-${this.actionCount}`;
  }

  /** Enregistre l'entrée ; une entrée de même `actionId` est remplacée en place. */
  record(entry: BrowserJournalEntry): void {
    const index = this.entries.findIndex((e) => e.actionId === entry.actionId);
    if (index >= 0) this.entries[index] = entry;
    else this.entries.push(entry);
    while (this.entries.length > MAX_JOURNAL_ENTRIES) this.entries.shift();
  }

  /** Entrées du journal, de la plus ancienne à la plus récente (copie). */
  journal(): BrowserJournalEntry[] {
    return [...this.entries];
  }

  addPendingRequest(requestId: Id): void {
    this.pending.push(requestId);
  }

  removePendingRequest(requestId: Id): void {
    const index = this.pending.indexOf(requestId);
    if (index >= 0) this.pending.splice(index, 1);
  }

  pendingRequests(): Id[] {
    return [...this.pending];
  }
}
