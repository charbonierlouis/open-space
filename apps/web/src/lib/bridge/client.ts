import {
  BRIDGE_CLOSE_CODES,
  BRIDGE_EVENT_TYPES,
  HEARTBEAT_TIMEOUT_MS,
  PROTOCOL_VERSION,
  type AppCommand,
  type BridgeEvent,
  type RejectionReason,
} from "@open-space/shared";

/** Statut de la connexion au bridge local. */
export type BridgeStatus =
  /** Aucune connexion demandée (ou déconnexion volontaire). */
  | "idle"
  /** Ouverture ou handshake en cours. */
  | "connecting"
  /** `bridge.hello` reçu : session authentifiée. */
  | "connected"
  /** Connexion perdue, une reconnexion automatique est programmée. */
  | "disconnected"
  /** Refus d'appairage : pas de reconnexion automatique, l'utilisateur doit agir. */
  | "rejected";

export interface BridgeState {
  status: BridgeStatus;
  /** Version du bridge, connue une fois connecté. */
  bridgeVersion: string | null;
  /** Horodatage (ms) du dernier `bridge.heartbeat` reçu. */
  lastHeartbeat: number | null;
  /** Raison du refus quand `status === "rejected"`. */
  rejection: RejectionReason | null;
  /** Version du protocole annoncée par le bridge lors d'un refus. */
  bridgeProtocolVersion: number | null;
  /** Nombre de tentatives de reconnexion consécutives. */
  attempt: number;
  /** Code de la dernière fermeture, pour le diagnostic. */
  lastCloseCode: number | null;
}

export const INITIAL_BRIDGE_STATE: BridgeState = {
  status: "idle",
  bridgeVersion: null,
  lastHeartbeat: null,
  rejection: null,
  bridgeProtocolVersion: null,
  attempt: 0,
  lastCloseCode: null,
};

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

/** Délai de reconnexion : backoff exponentiel plafonné, avec jitter (50 % à 100 % du délai). */
export function computeBackoff(
  attempt: number,
  baseMs = 1_000,
  maxMs = 30_000,
  random: () => number = Math.random,
): number {
  const raw = Math.min(maxMs, baseMs * 2 ** Math.max(0, attempt));
  return Math.round(raw * (0.5 + random() * 0.5));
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

  const update = (patch: Partial<BridgeState>) => {
    state = { ...state, ...patch };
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
    const delay = computeBackoff(state.attempt, baseDelayMs, maxDelayMs, random);
    // Les informations de session (version, dernier battement) ne valent plus rien hors connexion.
    update({
      status: "disconnected",
      attempt: state.attempt + 1,
      bridgeVersion: null,
      lastHeartbeat: null,
    });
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
    update({ status: "connecting", rejection: null });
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
        update({
          status: "connected",
          bridgeVersion: event.bridgeVersion,
          rejection: null,
          bridgeProtocolVersion: event.protocolVersion,
          attempt: 0,
        });
      } else if (event.type === "bridge.rejected") {
        update({ rejection: event.reason, bridgeProtocolVersion: event.protocolVersion });
      } else if (event.type === "bridge.heartbeat") {
        update({ lastHeartbeat: now() });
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
      update({ lastCloseCode: ev.code });
      // Le refus est fatal s'il est annoncé par le code de fermeture OU par `bridge.rejected`
      // (la fermeture peut arriver avec un autre code, ex. 1006) : on ne retente pas en boucle.
      const fatalReason: RejectionReason | null =
        ev.code === BRIDGE_CLOSE_CODES.invalid_token
          ? "invalid_token"
          : ev.code === BRIDGE_CLOSE_CODES.protocol_mismatch
            ? "protocol_mismatch"
            : state.rejection === "invalid_token" || state.rejection === "protocol_mismatch"
              ? state.rejection
              : null;
      if (fatalReason) {
        stopped = true;
        update({
          status: "rejected",
          rejection: fatalReason,
          bridgeVersion: null,
          lastHeartbeat: null,
        });
        return;
      }
      if (!stopped) scheduleReconnect();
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
