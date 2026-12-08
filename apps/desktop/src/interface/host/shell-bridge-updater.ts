import type { BridgeUpdater, UpdatePreparation } from "open-space-bridge/embedded";
import type { BridgeHostMessage } from "../../application/ports/bridge-host-message";

/** Délai maximal d'une préparation (recherche + téléchargement) sans réponse de la coque. */
export const DEFAULT_UPDATE_TIMEOUT_MS = 15 * 60_000;

export interface ShellBridgeUpdaterOptions {
  timeoutMs?: number;
}

interface Pending {
  requestId: number;
  onProgress: (percent: number) => void;
  settle: (result: UpdatePreparation) => void;
}

/**
 * `BridgeUpdater` de l'hôte : la mise à jour appartient à la coque (processus principal d'Electron),
 * l'hôte ne fait que relayer. Une seule préparation à la fois ; progression et résultats d'une autre
 * demande sont ignorés ; sans réponse de la coque après le délai, la préparation échoue.
 */
export class ShellBridgeUpdater implements BridgeUpdater {
  private pending: Pending | null = null;
  private nextRequestId = 0;
  private readonly timeoutMs: number;

  constructor(
    private readonly send: (message: BridgeHostMessage) => void,
    options: ShellBridgeUpdaterOptions = {},
  ) {
    this.timeoutMs = options.timeoutMs ?? DEFAULT_UPDATE_TIMEOUT_MS;
  }

  prepare(onProgress: (percent: number) => void): Promise<UpdatePreparation> {
    // Une préparation encore ouverte est abandonnée au profit de la nouvelle.
    this.pending?.settle({ kind: "failed" });
    const requestId = this.nextRequestId++;
    return new Promise<UpdatePreparation>((resolve) => {
      const timer = setTimeout(() => settle({ kind: "failed" }), this.timeoutMs);
      timer.unref();
      const settle = (result: UpdatePreparation): void => {
        if (this.pending?.requestId !== requestId) return;
        clearTimeout(timer);
        this.pending = null;
        resolve(result);
      };
      this.pending = { requestId, onProgress, settle };
      this.send({ type: "update-prepare", requestId });
    });
  }

  install(): Promise<void> {
    this.send({ type: "update-install" });
    return Promise.resolve();
  }

  /** Avancement du téléchargement venu de la coque. */
  handleProgress(requestId: number, percent: number): void {
    if (this.pending?.requestId === requestId) this.pending.onProgress(percent);
  }

  /** Résultat de la préparation venu de la coque. */
  handlePrepared(requestId: number, result: UpdatePreparation): void {
    if (this.pending?.requestId === requestId) this.pending.settle(result);
  }
}
