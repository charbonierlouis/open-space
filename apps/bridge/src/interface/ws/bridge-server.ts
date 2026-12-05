import type { AddressInfo } from "node:net";
import { BRIDGE_CLOSE_CODES, type BridgeEvent } from "@open-space/shared/contracts";
import {
  HANDSHAKE_TIMEOUT_MS,
  HEARTBEAT_INTERVAL_MS,
  PROTOCOL_VERSION,
  type RejectionReason,
} from "@open-space/shared/domain";
import { WebSocketServer, type RawData, type WebSocket } from "ws";
import {
  admitConnection,
  isMessageTooLarge,
  MAX_MESSAGE_BYTES,
} from "../../domain/connection/admission";
import type { Clock } from "../../application/ports/clock";
import type { Scheduler } from "../../application/ports/scheduler";
import type { AuthenticateConnection } from "../../application/authenticate-connection";
import type { Logger } from "../../application/ports/logger";
import type { PairingSecrets } from "../../application/ports/pairing-secrets";
import type { BridgeConfig } from "../../infrastructure/config/load-config";
import { toBridgeEvent } from "./event-mapper";
import type { CommandDispatcher } from "./command-dispatcher";
import { parseAppCommand } from "./command-parser";

export const BRIDGE_VERSION = "0.0.0";

/** Délai laissé au client pour accuser une fermeture initiée par le bridge, avant coupure sèche. */
export const REFUSAL_GRACE_MS = 1_000;
/** Tampon d'envoi (octets) au-delà duquel `deliverable.read` attend avant le morceau suivant. */
export const DRAIN_HIGH_WATER_BYTES = 1024 * 1024;
/** Intervalle de contrôle du tampon d'envoi pendant l'attente. */
const DRAIN_POLL_MS = 10;
/** Intervalle minimal entre deux messages de journal « saturé ». */
const SATURATION_LOG_INTERVAL_MS = 60_000;

export interface BridgeServer {
  /** Adresse d'écoute effective (toujours la boucle locale). */
  host: string;
  /** Port réellement utilisé (utile avec le port 0). */
  port: number;
  /** Token d'appairage à saisir dans l'app. */
  token: string;
  /** Diffuse un événement à toutes les sessions authentifiées. */
  broadcast(event: BridgeEvent): void;
  close(): Promise<void>;
}

/** Cas d'usage et services dont le serveur a besoin (assemblés par la racine de composition). */
export interface BridgeServerDeps {
  authenticate: AuthenticateConnection;
  dispatcher: CommandDispatcher;
  /** Génère le token d'appairage quand `config.token` est absent. */
  pairingSecrets: PairingSecrets;
  logger: Logger;
  /** Minuteries : coupure des connexions refusées dont le client ne répond pas. */
  scheduler: Scheduler;
  /** Horloge : limite la fréquence du journal de saturation. */
  clock: Clock;
  /** Arrête les sessions d'agents ; appelé à la fermeture, avant la coupure des connexions. */
  shutdown: () => Promise<void>;
  /** Une connexion s'est fermée (le navigateur : elle cesse de regarder les agents). */
  connectionClosed?: (connectionId: string) => void;
  /** Le nombre de connexions authentifiées (pages reliées) a changé ; sert l'état de la coque (#79). */
  linkedConnectionsChanged?: (count: number) => void;
}

/**
 * Contre-pression d'une connexion : se résout quand le tampon d'envoi est sous le seuil, ou quand la
 * connexion n'est plus ouverte (la lecture est alors annulée par la fermeture).
 */
function waitForDrain(ws: WebSocket): Promise<void> {
  return new Promise((resolve) => {
    const check = () => {
      if (ws.readyState !== ws.OPEN || ws.bufferedAmount <= DRAIN_HIGH_WATER_BYTES) resolve();
      else setTimeout(check, DRAIN_POLL_MS);
    };
    check();
  });
}

function rawLength(data: RawData): number {
  if (Array.isArray(data)) return data.reduce((total, chunk) => total + chunk.length, 0);
  return data instanceof ArrayBuffer ? data.byteLength : data.length;
}

function rawToString(data: RawData): string {
  if (typeof data === "string") return data;
  if (Array.isArray(data)) return Buffer.concat(data).toString("utf8");
  return Buffer.from(data as ArrayBuffer).toString("utf8");
}

export function createBridgeServer(
  config: BridgeConfig,
  deps: BridgeServerDeps,
): Promise<BridgeServer> {
  const { authenticate, dispatcher, logger, scheduler, clock } = deps;
  const token = config.token ?? deps.pairingSecrets.generateToken();
  const allowedOrigins = new Set(config.allowedOrigins);
  const authenticated = new Set<WebSocket>();
  // Connexions admises mais pas encore authentifiées (limitées par `admitConnection`).
  const pending = new Set<WebSocket>();
  let connectionCount = 0;

  const wss = new WebSocketServer({
    host: config.host,
    port: config.port,
    maxPayload: MAX_MESSAGE_BYTES,
    // Refus à l'upgrade HTTP (403). Sans en-tête Origin (client non navigateur), on refuse aussi.
    verifyClient: ({ origin }, done) => {
      if (typeof origin === "string" && allowedOrigins.has(origin)) done(true);
      else done(false, 403, "Origin non autorisée");
    },
  });

  const send = (ws: WebSocket, event: BridgeEvent): void => {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(event));
  };

  /**
   * Ferme une connexion refusée avant appairage : elle libère sa place immédiatement et, si le client
   * n'accuse pas la fermeture (`close()` attend 30 s par défaut), elle est coupée après un court délai.
   */
  const refuse = (ws: WebSocket, code: number, reason: string): void => {
    pending.delete(ws);
    ws.close(code, reason);
    const cancel = scheduler.schedule(REFUSAL_GRACE_MS, () => ws.terminate());
    ws.once("close", cancel);
  };

  const reject = (ws: WebSocket, reason: RejectionReason): void => {
    send(ws, { type: "bridge.rejected", reason, protocolVersion: PROTOCOL_VERSION });
    refuse(ws, BRIDGE_CLOSE_CODES[reason], reason);
  };

  let lastSaturationLog = Number.NEGATIVE_INFINITY;

  wss.on("connection", (ws, request) => {
    // Origine déjà vérifiée par `verifyClient` : affichée dans les demandes de liaison locales.
    const origin = request.headers.origin ?? "origine inconnue";
    connectionCount += 1;
    const connectionId = `c${connectionCount}`;
    // En tête, avant toute décision : une trame invalide (opcode réservé, > 1 Mo) émet 'error' même sur
    // une connexion refusée ; sans écouteur, l'événement ferait planter le processus.
    ws.on("error", () => ws.terminate());
    // Refus après l'upgrade (et non en HTTP) : le navigateur lit le code de fermeture 1013 et réessaie.
    if (admitConnection(pending.size) === "try_again_later") {
      const now = clock.now();
      if (now - lastSaturationLog >= SATURATION_LOG_INTERVAL_MS) {
        lastSaturationLog = now;
        logger.info("Connexions en attente saturées : nouvelles connexions refusées (1013).");
      }
      refuse(ws, 1013, "Try Again Later");
      return;
    }
    pending.add(ws);
    let isAlive = true;
    let heartbeat: NodeJS.Timeout | undefined;

    const handshakeTimer = setTimeout(() => reject(ws, "handshake_timeout"), HANDSHAKE_TIMEOUT_MS);

    ws.on("pong", () => {
      isAlive = true;
    });

    ws.on("message", (data, isBinary) => {
      // Une connexion déjà refusée (fermeture en cours) ignore les messages suivants : un seul refus,
      // une seule coupure programmée.
      if (ws.readyState !== ws.OPEN) return;
      // Avant appairage : plafond de 4 Ko. Après : `maxPayload` (1 Mo) coupe déjà dans ws ; ce test est une
      // défense en profondeur si cette option venait à changer.
      if (isMessageTooLarge(rawLength(data), authenticated.has(ws))) {
        clearTimeout(handshakeTimer);
        refuse(ws, 1009, "Message too big");
        return;
      }
      if (isBinary) {
        if (authenticated.has(ws)) send(ws, { type: "error", message: "message binaire refusé" });
        else {
          clearTimeout(handshakeTimer);
          reject(ws, "invalid_message");
        }
        return;
      }
      const parsed = parseAppCommand(rawToString(data));

      if (!authenticated.has(ws)) {
        // Avant authentification, seul un app.hello ou un app.pair valide est accepté.
        clearTimeout(handshakeTimer);
        const command = parsed.ok ? parsed.command : null;
        const refusal = authenticate.execute(
          command?.kind === "hello" || command?.kind === "pair" ? command : { kind: "other" },
          token,
          {
            accept: () => {
              pending.delete(ws);
              authenticated.add(ws);
              deps.linkedConnectionsChanged?.(authenticated.size);
              send(ws, {
                type: "bridge.hello",
                protocolVersion: PROTOCOL_VERSION,
                bridgeVersion: BRIDGE_VERSION,
              });
            },
            // Le token n'est livré qu'à la connexion appairée par code (jamais diffusé ni journalisé).
            deliverToken: (paired) => send(ws, { type: "bridge.paired", token: paired }),
            // Un onglet rechargé ou rouvert retrouve les demandes en cours (cette connexion seulement).
            publish: (event) => send(ws, toBridgeEvent(event)),
          },
        );
        if (refusal) {
          reject(ws, refusal);
          return;
        }
        heartbeat = setInterval(() => {
          if (!isAlive) {
            ws.terminate();
            return;
          }
          isAlive = false;
          ws.ping();
          send(ws, { type: "bridge.heartbeat", timestamp: Date.now() });
        }, HEARTBEAT_INTERVAL_MS);
        return;
      }

      dispatcher.dispatch(parsed, (event) => send(ws, event), {
        origin,
        connectionId,
        drained: () => waitForDrain(ws),
      });
    });

    ws.on("close", () => {
      deps.connectionClosed?.(connectionId);
      clearTimeout(handshakeTimer);
      if (heartbeat) clearInterval(heartbeat);
      if (authenticated.delete(ws)) deps.linkedConnectionsChanged?.(authenticated.size);
      pending.delete(ws);
    });
  });

  return new Promise((resolve, reject) => {
    wss.once("error", reject);
    wss.once("listening", () => {
      wss.off("error", reject);
      wss.on("error", (err) => logger.error("Erreur serveur WebSocket :", err));
      resolve({
        host: (wss.address() as AddressInfo).address,
        port: (wss.address() as AddressInfo).port,
        token,
        broadcast(event) {
          for (const ws of authenticated) send(ws, event);
        },
        close: async () => {
          // Interrompt les sessions d'agents (événements finaux diffusés avant la coupure).
          await deps.shutdown();
          await new Promise<void>((done) => {
            for (const ws of wss.clients) ws.terminate();
            wss.close(() => done());
          });
        },
      });
    });
  });
}
