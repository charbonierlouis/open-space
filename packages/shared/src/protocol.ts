/**
 * Protocole d'échange entre l'app web (navigateur) et le bridge local, via WebSocket.
 * Chaque message est un objet JSON discriminé par son champ `type`.
 *
 * Séquence de connexion (le client parle en premier) :
 *  1. Le navigateur ouvre `ws://localhost:<port>`. Le bridge vérifie l'en-tête `Origin` lors de
 *     l'upgrade HTTP et répond `403` si elle n'est pas autorisée (aucun message WebSocket n'est
 *     alors échangé ; côté navigateur, la fermeture apparaît avec le code 1006).
 *  2. L'app envoie `app.hello` (version du protocole + token d'appairage) dans les
 *     `HANDSHAKE_TIMEOUT_MS` qui suivent l'ouverture.
 *  3. Le bridge répond soit `bridge.hello` (succès, la session est authentifiée), soit
 *     `bridge.rejected` suivi de la fermeture avec le code `BRIDGE_CLOSE_CODES[reason]`.
 *  4. Une fois authentifié, le bridge émet `bridge.heartbeat` toutes les
 *     `HEARTBEAT_INTERVAL_MS` ; l'app considère la connexion morte au-delà de
 *     `HEARTBEAT_TIMEOUT_MS` sans message et se reconnecte.
 *
 * Avant `bridge.hello`, le bridge n'émet rien d'autre que `bridge.rejected` : aucune information
 * (version, agents…) ne fuit vers un client non authentifié.
 */
import type { AgentActivity, Id } from "./models";

export const PROTOCOL_VERSION = 1;

/** Port par défaut du serveur WebSocket du bridge (localhost uniquement). */
export const DEFAULT_BRIDGE_PORT = 4317;

/**
 * Origins autorisées par défaut à se connecter au bridge (app en développement local).
 * Le bridge y ajoute les Origins listées dans la variable d'environnement
 * `OPEN_SPACE_ALLOWED_ORIGINS` (séparées par des virgules, comparaison exacte, sans joker),
 * par exemple `OPEN_SPACE_ALLOWED_ORIGINS=https://open-space.vercel.app`.
 */
export const DEFAULT_ALLOWED_ORIGINS: readonly string[] = [
  "http://localhost:3000",
  "http://127.0.0.1:3000",
];

/** Délai laissé à l'app pour envoyer `app.hello` après l'ouverture de la connexion. */
export const HANDSHAKE_TIMEOUT_MS = 5_000;

/** Période d'émission de `bridge.heartbeat` une fois la session authentifiée. */
export const HEARTBEAT_INTERVAL_MS = 15_000;

/** Au-delà de ce délai sans aucun message du bridge, l'app considère la connexion morte. */
export const HEARTBEAT_TIMEOUT_MS = 3 * HEARTBEAT_INTERVAL_MS;

/** Raison d'un refus d'appairage, transmise dans `bridge.rejected`. */
export type RejectionReason =
  /** Token absent ou différent de celui généré par le bridge. */
  | "invalid_token"
  /** `app.hello.protocolVersion` différent de la version du bridge. */
  | "protocol_mismatch"
  /** `app.hello` non reçu dans les `HANDSHAKE_TIMEOUT_MS`. */
  | "handshake_timeout"
  /** Message illisible (JSON invalide, forme inattendue) ou autre commande reçue avant `app.hello`. */
  | "invalid_message";

/**
 * Codes de fermeture WebSocket (plage applicative 4000–4999) utilisés après `bridge.rejected`.
 * L'app ne doit PAS se reconnecter automatiquement sur `invalid_token` ni `protocol_mismatch`
 * (l'utilisateur doit agir) ; les autres fermetures déclenchent la reconnexion automatique.
 */
export const BRIDGE_CLOSE_CODES = {
  invalid_token: 4001,
  protocol_mismatch: 4002,
  handshake_timeout: 4003,
  invalid_message: 4004,
} as const satisfies Record<RejectionReason, number>;

/** Messages envoyés par le bridge vers l'app. */
export type BridgeEvent =
  /** Réponse à un `app.hello` valide : la session est authentifiée. */
  | { type: "bridge.hello"; protocolVersion: number; bridgeVersion: string }
  /** Refus d'appairage, toujours suivi de la fermeture de la connexion. */
  | {
      type: "bridge.rejected";
      reason: RejectionReason;
      /** Version du protocole du bridge, pour diagnostiquer un `protocol_mismatch`. */
      protocolVersion: number;
    }
  /** Battement périodique : prouve la réception temps réel et permet de détecter une connexion morte. */
  | { type: "bridge.heartbeat"; timestamp: number }
  | { type: "agent.status"; agentId: Id; activity: AgentActivity; detail?: string }
  | { type: "agent.tool_use"; agentId: Id; tool: string; input: unknown }
  | { type: "agent.message"; agentId: Id; text: string }
  | {
      type: "permission.request";
      requestId: Id;
      agentId: Id;
      tool: string;
      input: unknown;
    }
  | { type: "task.completed"; taskId: Id; agentId: Id; result: string }
  | { type: "error"; message: string };

/** Commandes envoyées par l'app vers le bridge (non fiables côté bridge : toujours valider). */
export type AppCommand =
  | { type: "app.hello"; protocolVersion: number; token: string }
  | { type: "task.assign"; taskId: Id; agentId: Id; prompt: string }
  | { type: "agent.interrupt"; agentId: Id }
  | { type: "permission.response"; requestId: Id; allow: boolean };

export type BridgeEventType = BridgeEvent["type"];
export type AppCommandType = AppCommand["type"];

/**
 * Liste exhaustive des types de commandes, vérifiée à la compilation (ajouter une commande sans
 * l'ajouter ici est une erreur de type). Sert de premier filtre au bridge avant la validation
 * détaillée des champs.
 */
const APP_COMMAND_TYPE_RECORD: Record<AppCommandType, true> = {
  "app.hello": true,
  "task.assign": true,
  "agent.interrupt": true,
  "permission.response": true,
};
export const APP_COMMAND_TYPES = Object.keys(APP_COMMAND_TYPE_RECORD) as readonly AppCommandType[];

/** Liste exhaustive des types d'événements, vérifiée à la compilation. */
const BRIDGE_EVENT_TYPE_RECORD: Record<BridgeEventType, true> = {
  "bridge.hello": true,
  "bridge.rejected": true,
  "bridge.heartbeat": true,
  "agent.status": true,
  "agent.tool_use": true,
  "agent.message": true,
  "permission.request": true,
  "task.completed": true,
  error: true,
};
export const BRIDGE_EVENT_TYPES = Object.keys(
  BRIDGE_EVENT_TYPE_RECORD,
) as readonly BridgeEventType[];
