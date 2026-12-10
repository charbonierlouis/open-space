import { settleUsage, nextResetAt, UNKNOWN_USAGE, type UsageState } from "../domain/claude-usage";
import {
  dismissAlert,
  forgetStaleDismissals,
  pendingAlert,
  type Dismissals,
  type UsageAlert,
} from "../domain/usage-alert";
import { usagePause, type UsagePause } from "../domain/usage-pause";
import type { Clock, UsageLink } from "./ports";

/** État observable de l'utilisation de Claude (immuable : un nouvel objet à chaque changement). */
export interface ClaudeUsageState {
  /** Utilisation, remise à zéro locale appliquée à la dernière lecture. */
  readonly usage: UsageState;
  /** Alerte à 80 % non acquittée ; `null` sinon. */
  readonly alert: UsageAlert | null;
  /** Pause de la répartition ; `null` quand les agents peuvent travailler. */
  readonly pause: UsagePause | null;
  /** Prochaine remise à zéro connue : relire l'état à cette échéance (jauge, pause, alerte). */
  readonly nextChangeAt: number | null;
}

const sameAlert = (a: UsageAlert | null, b: UsageAlert | null): boolean =>
  JSON.stringify(a) === JSON.stringify(b);
const samePause = (a: UsagePause | null, b: UsagePause | null): boolean =>
  a?.window === b?.window && a?.resumesAt === b?.resumesAt;

/**
 * Magasin observable de l'utilisation de Claude : une seule source pour la jauge, « Ma journée »,
 * l'alerte et la pause de la répartition (le dernier `claude.usage` diffusé par le bridge). Suit le
 * contrat d'un store externe (`getState` renvoie la même référence tant que rien ne change).
 */
export class ClaudeUsageStore {
  private raw: UsageState = UNKNOWN_USAGE;
  private dismissals: Dismissals = {};
  private state: ClaudeUsageState = {
    usage: UNKNOWN_USAGE,
    alert: null,
    pause: null,
    nextChangeAt: null,
  };
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly link: UsageLink,
    private readonly clock: Clock,
  ) {}

  /** Se met à l'écoute du lien ; renvoie l'arrêt. */
  start(): () => void {
    return this.link.subscribe((notice) => {
      this.raw = notice.type === "usage" ? notice.usage : UNKNOWN_USAGE;
      if (notice.type === "unlinked") this.dismissals = {};
      this.refresh();
    });
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getState(): ClaudeUsageState {
    return this.state;
  }

  /** « Compris » : l'alerte ne revient pas avant la remise à zéro ou une montée du niveau. */
  acknowledgeAlert(): void {
    this.dismissals = dismissAlert(this.dismissals, this.raw, this.clock.now());
    this.refresh();
  }

  /** Relit l'horloge : une remise à zéro passée lève la pause et l'alerte sans nouvel événement. */
  refresh(): void {
    const next = this.compute();
    const prev = this.state;
    if (
      next.usage === prev.usage &&
      sameAlert(next.alert, prev.alert) &&
      samePause(next.pause, prev.pause) &&
      next.nextChangeAt === prev.nextChangeAt
    ) {
      return;
    }
    this.state = next;
    for (const listener of [...this.listeners]) listener();
  }

  /** Lecture à l'instant : la répartition s'en sert, sans attendre une publication. */
  isPaused(): boolean {
    return usagePause(this.raw, this.clock.now()) !== null;
  }

  private compute(): ClaudeUsageState {
    const now = this.clock.now();
    const settled = settleUsage(this.raw, now);
    this.dismissals = forgetStaleDismissals(this.dismissals, this.raw, now);
    // Même référence tant que la mesure ne change pas : `useSyncExternalStore` ne re-rend pas.
    const usage = sameUsage(this.state.usage, settled) ? this.state.usage : settled;
    const pause = usagePause(this.raw, now);
    const resets = [nextResetAt(settled), pause?.resumesAt ?? null].filter((at) => at !== null);
    return {
      usage,
      alert: pendingAlert(this.raw, this.dismissals, now),
      pause,
      nextChangeAt: resets.length === 0 ? null : Math.min(...resets),
    };
  }
}

const sameUsage = (a: UsageState, b: UsageState): boolean =>
  JSON.stringify(a) === JSON.stringify(b);
