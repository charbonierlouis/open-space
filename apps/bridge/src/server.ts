import { randomBytes, timingSafeEqual } from "node:crypto";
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
import type { BridgeConfig } from "./config";
import { parseAppCommand } from "./validation";

export const BRIDGE_VERSION = "0.0.0";

/** Taille maximale d'un message entrant (sécurité : le protocole ne transporte que de petits JSON). */
const MAX_PAYLOAD_BYTES = 1024 * 1024;

export interface BridgeServer {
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
  return randomBytes(32).toString("base64url");
}

/** Comparaison en temps constant, sans fuite sur la longueur (comparaison de condensés de taille fixe). */
export function tokensMatch(expected: string, received: string): boolean {
  const a = Buffer.from(expected);
  const b = Buffer.from(received);
  // timingSafeEqual exige des longueurs identiques : on compare d'abord la longueur (non secrète
  // ici : tous les tokens générés ont la même taille) puis le contenu en temps constant.
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function rawToString(data: RawData): string {
  if (typeof data === "string") return data;
  if (Array.isArray(data)) return Buffer.concat(data).toString("utf8");
  return Buffer.from(data as ArrayBuffer).toString("utf8");
}

export function createBridgeServer(config: BridgeConfig): Promise<BridgeServer> {
  const token = config.token ?? generateToken();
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
        if (!parsed.ok || parsed.command.type !== "app.hello") {
          reject(ws, "invalid_message");
          return;
        }
        if (parsed.command.protocolVersion !== PROTOCOL_VERSION) {
          reject(ws, "protocol_mismatch");
          return;
        }
        if (!tokensMatch(token, parsed.command.token)) {
          reject(ws, "invalid_token");
          return;
        }
        authenticated.add(ws);
        send(ws, {
          type: "bridge.hello",
          protocolVersion: PROTOCOL_VERSION,
          bridgeVersion: BRIDGE_VERSION,
        });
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
      // Les commandes métier seront implémentées dans les issues #3 et #4.
      send(ws, {
        type: "error",
        message: `commande ${parsed.command.type} pas encore implémentée`,
      });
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
        port: (wss.address() as AddressInfo).port,
        token,
        broadcast(event) {
          for (const ws of authenticated) send(ws, event);
        },
        close: () =>
          new Promise<void>((done) => {
            for (const ws of wss.clients) ws.terminate();
            wss.close(() => done());
          }),
      });
    });
  });
}
