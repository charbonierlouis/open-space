import {
  BRIDGE_EVENT_TYPES,
  HEARTBEAT_TIMEOUT_MS,
  PROTOCOL_VERSION,
  type AppCommand,
  type BridgeEvent,
} from "@open-space/shared";
import { computeBackoff as domainBackoff } from "@/features/bridge-connection/domain/backoff";
import {
  INITIAL_BRIDGE_STATE,
  applyClose,
  applySignal,
  markDisconnected,
  startConnecting,
  type BridgeState,
  type BridgeStatus,
} from "@/features/bridge-connection/domain/connection-state";

// Façade temporaire (migration #26) : l'état vit désormais dans le domaine.
export { INITIAL_BRIDGE_STATE };
export type { BridgeState, BridgeStatus };

/** Sous-ensemble de l'API WebSocket du navigateur utilisé par le client (permet de le simuler). */
export interface WebSocketLike {
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev: { code: number }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  send(data: string): void;
  close(code?: number, reason?: string): void;
}
export type WebSocketFactory = new (url: string) => WebSocketLike;

export interface BridgeClientOptions {
  url: string;
  token: string;
  onState: (state: BridgeState) => void;
  onEvent?: (event: BridgeEvent) => void;
  WebSocketImpl?: WebSocketFactory;
  /** Délai de base du backoff (ms). */
  baseDelayMs?: number;
  /** Plafond du backoff (ms). */
  maxDelayMs?: number;
  /** Source d'aléa dans [0,1[ pour le jitter. */
  random?: () => number;
  /** Horloge, pour horodater les battements. */
  now?: () => number;
}

export interface BridgeClient {
  connect(): void;
  /** Ferme définitivement la connexion (pas de reconnexion). */
  close(): void;
  send(command: AppCommand): boolean;
}

const EVENT_TYPES: ReadonlySet<string> = new Set(BRIDGE_EVENT_TYPES);

/** Parse un message brut ; renvoie `null` si JSON invalide ou type inconnu. */
export function parseBridgeEvent(data: unknown): BridgeEvent | null {
  if (typeof data !== "string") return null;
  let value: unknown;
  try {
    value = JSON.parse(data);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const type = (value as { type?: unknown }).type;
  if (typeof type !== "string" || !EVENT_TYPES.has(type)) return null;
  return value as BridgeEvent;
}

/** Délai de reconnexion (façade : la politique vit dans le domaine). */
export function computeBackoff(
  attempt: number,
  baseMs = 1_000,
  maxMs = 30_000,
  random: () => number = Math.random,
): number {
  return domainBackoff(attempt, random, baseMs, maxMs);
}

export function createBridgeClient(options: BridgeClientOptions): BridgeClient {
  const {
    url,
    token,
    onState,
    onEvent,
    baseDelayMs = 1_000,
    maxDelayMs = 30_000,
    random = Math.random,
    now = Date.now,
  } = options;
  const Impl: WebSocketFactory =
    options.WebSocketImpl ?? (globalThis.WebSocket as unknown as WebSocketFactory);

  let state: BridgeState = { ...INITIAL_BRIDGE_STATE };
  let socket: WebSocketLike | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let watchdog: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;

  const emit = (next: BridgeState) => {
    state = next;
    onState(state);
  };

  const clearTimers = () => {
    if (reconnectTimer) clearTimeout(reconnectTimer);
    if (watchdog) clearTimeout(watchdog);
    reconnectTimer = null;
    watchdog = null;
  };

  const detach = (ws: WebSocketLike) => {
    ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
  };

  const scheduleReconnect = () => {
    const delay = domainBackoff(state.attempt, random, baseDelayMs, maxDelayMs);
    emit(markDisconnected(state));
    reconnectTimer = setTimeout(open, delay);
  };

  const armWatchdog = () => {
    if (watchdog) clearTimeout(watchdog);
    watchdog = setTimeout(() => {
      // Aucun message depuis trop longtemps : connexion morte.
      const ws = socket;
      socket = null;
      if (ws) {
        detach(ws);
        try {
          ws.close();
        } catch {
          // déjà fermée
        }
      }
      if (!stopped) scheduleReconnect();
    }, HEARTBEAT_TIMEOUT_MS);
  };

  function open() {
    if (stopped) return;
    reconnectTimer = null;
    emit(startConnecting(state));
    let ws: WebSocketLike;
    try {
      ws = new Impl(url);
    } catch {
      scheduleReconnect();
      return;
    }
    socket = ws;

    ws.onopen = () => {
      armWatchdog();
      const hello: AppCommand = { type: "app.hello", protocolVersion: PROTOCOL_VERSION, token };
      ws.send(JSON.stringify(hello));
    };

    ws.onmessage = (ev) => {
      const event = parseBridgeEvent(ev.data);
      if (!event) return;
      armWatchdog();
      if (event.type === "bridge.hello") {
        emit(
          applySignal(
            state,
            {
              type: "hello",
              protocolVersion: event.protocolVersion,
              bridgeVersion: event.bridgeVersion,
            },
            now(),
          ),
        );
      } else if (event.type === "bridge.rejected") {
        emit(
          applySignal(
            state,
            { type: "rejected", reason: event.reason, protocolVersion: event.protocolVersion },
            now(),
          ),
        );
      } else if (event.type === "bridge.heartbeat") {
        emit(applySignal(state, { type: "heartbeat" }, now()));
      }
      onEvent?.(event);
    };

    ws.onerror = () => {
      // L'événement `close` suit toujours : la gestion se fait là.
    };

    ws.onclose = (ev) => {
      if (socket !== ws) return;
      socket = null;
      if (watchdog) clearTimeout(watchdog);
      watchdog = null;
      const delay = domainBackoff(state.attempt, random, baseDelayMs, maxDelayMs);
      const next = applyClose(state, ev.code);
      emit(next);
      if (next.status === "rejected") {
        stopped = true;
        return;
      }
      if (!stopped) reconnectTimer = setTimeout(open, delay);
    };
  }

  return {
    connect() {
      stopped = false;
      clearTimers();
      if (socket) {
        detach(socket);
        socket.close();
        socket = null;
      }
      state = { ...INITIAL_BRIDGE_STATE };
      open();
    },
    close() {
      stopped = true;
      clearTimers();
      if (socket) {
        detach(socket);
        try {
          socket.close(1000);
        } catch {
          // déjà fermée
        }
        socket = null;
      }
      state = { ...INITIAL_BRIDGE_STATE };
      onState(state);
    },
    send(command) {
      if (!socket || state.status !== "connected") return false;
      socket.send(JSON.stringify(command));
      return true;
    },
  };
}
