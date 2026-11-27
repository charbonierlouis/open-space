import type { BridgeTransport, TransportHandle, TransportHandlers } from "../application/ports";
import type { InboundBridgeMessage } from "../domain/bridge-message";
import { parseBridgeEvent } from "./parse-bridge-event";
import { toAppCommand, toConnectionSignal } from "./protocol-mapper";

/** Sous-ensemble de l'API WebSocket du navigateur utilisé par le transport (permet de le simuler). */
export interface WebSocketLike {
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev: { code: number }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  send(data: string): void;
  close(code?: number, reason?: string): void;
}
export type WebSocketFactory = new (url: string) => WebSocketLike;

/** Transport vers le bridge par `WebSocket` : JSON, traduction DTO ⇄ domaine. */
export class BrowserWebSocketTransport implements BridgeTransport {
  /** `WebSocketImpl` : le `WebSocket` global (résolu à l'ouverture) si absent. */
  constructor(private readonly WebSocketImpl?: WebSocketFactory) {}

  open(url: string, handlers: TransportHandlers): TransportHandle {
    const Impl = this.WebSocketImpl ?? (globalThis.WebSocket as unknown as WebSocketFactory);
    const ws = new Impl(url);

    ws.onopen = () => handlers.onOpen();
    ws.onmessage = (ev) => {
      const event = parseBridgeEvent(ev.data);
      if (!event) return;
      handlers.onActivity();
      const signal = toConnectionSignal(event);
      if (signal) handlers.onSignal(signal);
      // `bridge.paired` invalide : écarté, le token ne doit pas être transmis aux autres contextes.
      else if (event.type === "bridge.paired") return;
      else handlers.onMessage(event as unknown as InboundBridgeMessage);
    };
    ws.onerror = () => {
      // L'événement `close` suit toujours : la gestion se fait là.
    };
    ws.onclose = (ev) => handlers.onClose(ev.code);

    return {
      send: (command) => ws.send(JSON.stringify(toAppCommand(command))),
      close: (code) => {
        ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
        try {
          ws.close(code);
        } catch {
          // déjà fermée
        }
      },
    };
  }
}
