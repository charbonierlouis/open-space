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
}

/** Les commandes émises sans abonné (scène pas encore chargée) sont ignorées. */
export function createCameraCommands(): CameraCommandChannel {
  const handlers = new Set<(command: CameraCommand) => void>();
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
      return () => {
        handlers.delete(entry);
      };
    },
  };
}
