import type { LinkedSignal } from "../application/ports";

const CHANNEL_NAME = "open-space:link";

/** Sous-ensemble de `BroadcastChannel` utilisé ici (permet de le simuler). */
export interface ChannelLike {
  onmessage: ((event: { data: unknown }) => void) | null;
  postMessage(message: unknown): void;
  close(): void;
}

/**
 * Signal « relié » par `BroadcastChannel` : le seul message est `{ type: "paired" }`, jamais le token.
 * Les autres messages sont écartés. Sans `BroadcastChannel` (navigateur ancien), rien ne se passe :
 * les onglets restent simplement sans nouvelle les uns des autres.
 */
export class BroadcastLinkedSignal implements LinkedSignal {
  constructor(
    private readonly create: (name: string) => ChannelLike = (name) =>
      new BroadcastChannel(name) as ChannelLike,
  ) {}

  notifyPaired(): void {
    try {
      const channel = this.create(CHANNEL_NAME);
      channel.postMessage({ type: "paired" });
      channel.close();
    } catch {
      // Pas de BroadcastChannel : le signal est facultatif.
    }
  }

  onPaired(listener: () => void): () => void {
    try {
      const channel = this.create(CHANNEL_NAME);
      channel.onmessage = (event) => {
        if (isPairedMessage(event.data)) listener();
      };
      return () => channel.close();
    } catch {
      return () => {};
    }
  }
}

function isPairedMessage(data: unknown): boolean {
  if (typeof data !== "object" || data === null) return false;
  const keys = Object.keys(data);
  return keys.length === 1 && (data as { type?: unknown }).type === "paired";
}
