import type {
  BridgeTransport,
  TransportHandle,
  TransportHandlers,
} from "@/features/bridge-connection/application/ports";
import type { InboundBridgeMessage } from "@/features/bridge-connection/domain/bridge-message";
import type { BridgeCommand } from "@/features/bridge-connection/domain/commands";
import type { ConnectionSignal } from "@/features/bridge-connection/domain/signals";

/** Une connexion ouverte par le cœur, pilotée par le test comme le ferait le bridge. */
export class FakeConnection implements TransportHandle {
  readonly sent: BridgeCommand[] = [];
  closed = false;
  closeCode: number | undefined;

  constructor(
    readonly url: string,
    private readonly handlers: TransportHandlers,
  ) {}

  send(command: BridgeCommand): void {
    this.sent.push(command);
  }

  close(code?: number): void {
    this.closed = true;
    this.closeCode = code;
  }

  /** Le transport est ouvert. */
  open(): void {
    this.handlers.onOpen();
  }

  /** Message valide du bridge, traduit en signal. */
  receive(signal: ConnectionSignal): void {
    this.handlers.onActivity();
    this.handlers.onSignal(signal);
  }

  /** Message valide d'un autre contexte, transmis tel quel par le transport. */
  receiveMessage(message: InboundBridgeMessage): void {
    this.handlers.onActivity();
    this.handlers.onMessage(message);
  }

  /** Message valide qui n'est pas un signal de connexion (autre contexte). */
  receiveOtherEvent(): void {
    this.handlers.onActivity();
  }

  /** Fermeture par le bridge (ou le réseau). */
  serverClose(code: number): void {
    this.handlers.onClose(code);
  }
}

/** Transport en mémoire : enregistre les connexions ouvertes. Ne détache pas les anciennes. */
export class FakeBridgeTransport implements BridgeTransport {
  readonly connections: FakeConnection[] = [];
  /** Fait échouer les ouvertures (constructeur du WebSocket qui lève). */
  failOpen = false;
  /** Appelé pendant `open()`, avant son retour : simule un transport qui délivre des callbacks synchrones. */
  duringOpen: ((connection: FakeConnection) => void) | null = null;

  open(url: string, handlers: TransportHandlers): TransportHandle {
    if (this.failOpen) throw new Error("ouverture impossible");
    const connection = new FakeConnection(url, handlers);
    this.connections.push(connection);
    this.duringOpen?.(connection);
    return connection;
  }

  get last(): FakeConnection {
    return this.connections[this.connections.length - 1]!;
  }
}
