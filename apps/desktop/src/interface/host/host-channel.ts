import type { BridgeHostMessage } from "../../application/ports/bridge-host-message";

/** Canal entre l'hôte du bridge et la coque. */
export interface HostChannel {
  /** Envoie un message à la coque ; la promesse se résout quand il est parti (avant de quitter). */
  send(message: BridgeHostMessage): Promise<void> | void;
  /** Message brut (non fiable) de la coque. */
  onMessage(listener: (raw: unknown) => void): void;
  /** La coque a disparu : le canal est fermé. */
  onClose(listener: () => void): void;
}

/** Ce qu'on utilise du `parentPort` d'un processus utilitaire d'Electron. */
export interface ParentPortLike {
  postMessage(message: unknown): void;
  on(event: "message", listener: (event: { data: unknown }) => void): void;
}

/** Canal du processus utilitaire d'Electron (`process.parentPort`). */
export function parentPortChannel(port: ParentPortLike): HostChannel {
  return {
    send: (message) => port.postMessage(message),
    onMessage: (listener) => port.on("message", (event) => listener(event.data)),
    // Electron termine le processus utilitaire avec l'application : pas d'événement de fermeture.
    onClose: () => {},
  };
}

/** Ce qu'on utilise d'un processus Node lancé avec `child_process.fork` (canal IPC). */
export interface NodeIpcProcess {
  send?: (message: unknown, callback?: (error: Error | null) => void) => boolean;
  on(event: "message", listener: (message: unknown) => void): unknown;
  on(event: "disconnect", listener: () => void): unknown;
}

/** Canal IPC de Node : imite `parentPort` pour les tests d'intégration (et le lancement hors Electron). */
export function nodeIpcChannel(proc: NodeIpcProcess): HostChannel {
  return {
    send: (message) =>
      new Promise<void>((resolve) => {
        if (!proc.send) return resolve();
        proc.send(message, () => resolve());
      }),
    onMessage: (listener) => void proc.on("message", listener),
    onClose: (listener) => void proc.on("disconnect", listener),
  };
}
