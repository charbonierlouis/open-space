import type { AddressInfo } from "node:net";
import {
  BRIDGE_CLOSE_CODES,
  HANDSHAKE_TIMEOUT_MS,
  HEARTBEAT_INTERVAL_MS,
  PROTOCOL_VERSION,
  type BridgeEvent,
  type RejectionReason,
} from "@open-space/shared";
import { WebSocketServer, type RawData, type WebSocket } from "ws";
import { AgentRunner, type QueryFn } from "./agent-runner";
import type { BridgeConfig } from "./config";
import type { Logger } from "./application/ports/logger";
import type { PairingSecrets } from "./application/ports/pairing-secrets";
import { decideHandshake } from "./domain/connection/handshake";
import { formatEventLog } from "./event-log";
import { ConsoleLogger } from "./infrastructure/system/console-logger";
import { CryptoPairingSecrets } from "./infrastructure/system/crypto-pairing-secrets";
import { parseAppCommand } from "./validation";

export const BRIDGE_VERSION = "0.0.0";

/** Taille maximale d'un message entrant (sécurité : le protocole ne transporte que de petits JSON). */
const MAX_PAYLOAD_BYTES = 1024 * 1024;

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

/** Génère un token d'appairage aléatoire (256 bits, base64url). */
export function generateToken(): string {
  return new CryptoPairingSecrets().generateToken();
}

/** Comparaison en temps constant, sans fuite sur la longueur (comparaison de condensés de taille fixe). */
export function tokensMatch(expected: string, received: string): boolean {
  return new CryptoPairingSecrets().matches(expected, received);
}

function rawToString(data: RawData): string {
  if (typeof data === "string") return data;
  if (Array.isArray(data)) return Buffer.concat(data).toString("utf8");
  return Buffer.from(data as ArrayBuffer).toString("utf8");
}

/** Dépendances injectables (tests). */
export interface BridgeServerDeps {
  /** Remplace `query()` du SDK Claude Agent. */
  queryFn?: QueryFn;
  /** Destination des logs d'événements (console par défaut). */
  log?: (line: string) => void;
  /** Génération et comparaison du token d'appairage (crypto Node par défaut). */
  pairingSecrets?: PairingSecrets;
  /** Journal (console par défaut) ; `log` prime pour les lignes d'événements. */
  logger?: Logger;
}

export function createBridgeServer(
  config: BridgeConfig,
  deps: BridgeServerDeps = {},
): Promise<BridgeServer> {
  const logger = deps.logger ?? new ConsoleLogger();
  const log = deps.log ?? ((line: string) => logger.info(line));
  const pairingSecrets = deps.pairingSecrets ?? new CryptoPairingSecrets();
  const token = config.token ?? pairingSecrets.generateToken();
  const allowedOrigins = new Set(config.allowedOrigins);
  const authenticated = new Set<WebSocket>();

  const wss = new WebSocketServer({
    host: config.host,
    port: config.port,
    maxPayload: MAX_PAYLOAD_BYTES,
    // Refus à l'upgrade HTTP (403). Sans en-tête Origin (client non navigateur), on refuse aussi.
    verifyClient: ({ origin }, done) => {
      if (typeof origin === "string" && allowedOrigins.has(origin)) done(true);
      else done(false, 403, "Origin non autorisée");
    },
  });

  const send = (ws: WebSocket, event: BridgeEvent): void => {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(event));
  };

  // Les sessions d'agents appartiennent au bridge, pas à une connexion : elles survivent aux
  // déconnexions et leurs événements sont diffusés à toutes les sessions authentifiées.
  const emit = (event: BridgeEvent): void => {
    const line = formatEventLog(event);
    if (line) log(line);
    for (const client of authenticated) send(client, event);
  };
  const runner = new AgentRunner({
    workspaceRoot: config.workspaceRoot,
    maxConcurrentAgents: config.maxConcurrentAgents,
    emit,
    queryFn: deps.queryFn,
  });

  const reject = (ws: WebSocket, reason: RejectionReason): void => {
    send(ws, { type: "bridge.rejected", reason, protocolVersion: PROTOCOL_VERSION });
    ws.close(BRIDGE_CLOSE_CODES[reason], reason);
  };

  wss.on("connection", (ws) => {
    let isAlive = true;
    let heartbeat: NodeJS.Timeout | undefined;

    const handshakeTimer = setTimeout(() => reject(ws, "handshake_timeout"), HANDSHAKE_TIMEOUT_MS);

    ws.on("pong", () => {
      isAlive = true;
    });

    ws.on("message", (data, isBinary) => {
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
        // Avant authentification, seul app.hello valide est accepté.
        clearTimeout(handshakeTimer);
        const hello = parsed.ok && parsed.command.type === "app.hello" ? parsed.command : null;
        const refusal = decideHandshake(
          hello
            ? {
                kind: "hello",
                protocolVersion: hello.protocolVersion,
                tokenMatches: () => pairingSecrets.matches(token, hello.token),
              }
            : { kind: "other" },
        );
        if (refusal) {
          reject(ws, refusal);
          return;
        }
        authenticated.add(ws);
        send(ws, {
          type: "bridge.hello",
          protocolVersion: PROTOCOL_VERSION,
          bridgeVersion: BRIDGE_VERSION,
        });
        // Un onglet rechargé ou rouvert retrouve les demandes en cours (cette connexion seulement).
        // Statut `waiting_permission` d'abord (comme en direct), puis les demandes elles-mêmes.
        for (const status of runner.pendingPermissionStatuses()) send(ws, status);
        for (const pendingRequest of runner.pendingPermissionRequests()) send(ws, pendingRequest);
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

      if (!parsed.ok) {
        send(ws, { type: "error", message: `commande invalide : ${parsed.error}` });
        return;
      }
      if (parsed.command.type === "app.hello") {
        send(ws, { type: "error", message: "déjà authentifié" });
        return;
      }
      if (parsed.command.type === "task.assign") {
        runner.assign(parsed.command);
        return;
      }
      if (parsed.command.type === "agent.interrupt") {
        runner.interrupt(parsed.command.agentId);
        return;
      }
      // permission.response : seule commande restante. Inconnue ou déjà résolue : erreur à l'émetteur.
      const { requestId, allow, message } = parsed.command;
      if (!runner.respond(requestId, allow, message)) {
        send(ws, {
          type: "error",
          message: "demande de permission inconnue ou déjà résolue",
          requestId,
        });
      }
    });

    ws.on("close", () => {
      clearTimeout(handshakeTimer);
      if (heartbeat) clearInterval(heartbeat);
      authenticated.delete(ws);
    });
    ws.on("error", () => ws.terminate());
  });

  return new Promise((resolve, reject) => {
    wss.once("error", reject);
    wss.once("listening", () => {
      wss.off("error", reject);
      wss.on("error", (err) => console.error("Erreur serveur WebSocket :", err));
      resolve({
        host: (wss.address() as AddressInfo).address,
        port: (wss.address() as AddressInfo).port,
        token,
        broadcast(event) {
          for (const ws of authenticated) send(ws, event);
        },
        close: async () => {
          // Interrompt les sessions d'agents (événements finaux diffusés avant la coupure).
          await runner.shutdown();
          await new Promise<void>((done) => {
            for (const ws of wss.clients) ws.terminate();
            wss.close(() => done());
          });
        },
      });
    });
  });
}
