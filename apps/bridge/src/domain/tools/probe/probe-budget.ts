import { MAX_TOOL_PROBES_PER_WINDOW, TOOL_PROBE_WINDOW_MS } from "@open-space/shared/domain";

/** Sondes en cours pour tout le bridge, toutes connexions confondues. */
export const MAX_CONCURRENT_PROBES_PER_BRIDGE = 4;

/**
 * Budget de sondes d'UNE connexion : au plus `MAX_TOOL_PROBES_PER_WINDOW` sondes par fenêtre
 * glissante de `TOOL_PROBE_WINDOW_MS`, et une seule en cours. Un refus ne consomme rien.
 */
export class ProbeBudget {
  private readonly starts: number[] = [];
  private running = false;

  /** Démarre une sonde à l'instant `now` (ms) si le budget le permet ; sinon `false`. */
  tryStart(now: number): boolean {
    if (this.running) return false;
    while (this.starts.length > 0 && now - this.starts[0]! >= TOOL_PROBE_WINDOW_MS) {
      this.starts.shift();
    }
    if (this.starts.length >= MAX_TOOL_PROBES_PER_WINDOW) return false;
    this.starts.push(now);
    this.running = true;
    return true;
  }

  /** La sonde en cours est finie (la place dans la fenêtre reste prise). */
  finish(): void {
    this.running = false;
  }
}
