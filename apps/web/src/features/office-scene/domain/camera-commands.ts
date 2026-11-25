export type CameraCommand = "zoom-in" | "zoom-out" | "fit";

/** Ce que l'extérieur peut demander à la caméra (boutons flottants de la page). */
export interface CameraCommands {
  zoomIn(): void;
  zoomOut(): void;
  /** Recadre la vue sur la zone courante (étage ou bureau ciblé). */
  fit(): void;
}

/** Canal de commandes : la scène s'y abonne, l'extérieur émet. */
export interface CameraCommandChannel extends CameraCommands {
  subscribe(handler: (command: CameraCommand) => void): () => void;
  /** Vrai quand la scène est abonnée : les commandes ont alors un effet. */
  isReady(): boolean;
  /** Observe les changements de `isReady()` et `hasFailed()` ; renvoie la fonction de désabonnement. */
  onReadyChange(listener: () => void): () => void;
  /** Vrai quand la scène a échoué (WebGL, chargement) : les commandes n'auront jamais d'effet. */
  hasFailed(): boolean;
  /** Appelé par la scène (ou son filet d'erreur) quand elle échoue ; sans effet les fois suivantes. */
  reportFailure(): void;
}

/** Les commandes émises sans abonné (scène pas encore chargée) sont ignorées. */
export function createCameraCommands(): CameraCommandChannel {
  const handlers = new Set<(command: CameraCommand) => void>();
  const readyListeners = new Set<() => void>();
  let failed = false;
  const notifyReady = () => {
    for (const listener of [...readyListeners]) listener();
  };
  const emit = (command: CameraCommand) => {
    for (const handler of [...handlers]) handler(command);
  };
  return {
    zoomIn: () => emit("zoom-in"),
    zoomOut: () => emit("zoom-out"),
    fit: () => emit("fit"),
    subscribe(handler) {
      // Enveloppe unique : deux abonnements de la même fonction restent indépendants.
      const entry = (command: CameraCommand) => handler(command);
      handlers.add(entry);
      if (handlers.size === 1) notifyReady();
      return () => {
        if (!handlers.delete(entry)) return;
        if (handlers.size === 0) notifyReady();
      };
    },
    isReady: () => handlers.size > 0,
    hasFailed: () => failed,
    reportFailure() {
      if (failed) return;
      failed = true;
      notifyReady();
    },
    onReadyChange(listener) {
      const entry = () => listener();
      readyListeners.add(entry);
      return () => {
        readyListeners.delete(entry);
      };
    },
  };
}
