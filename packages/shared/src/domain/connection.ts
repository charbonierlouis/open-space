/**
 * Shared kernel — contexte « Connexion app ↔ bridge » : règles que le web et le bridge doivent
 * partager à l'identique (une version ou un délai qui diverge entre les deux est un bug). Les
 * contrats de transport (`contracts/protocol.ts`) les réexportent (voir docs/architecture.md).
 */

/**
 * Version du protocole WebSocket. Un changement non rétrocompatible de `contracts/protocol.ts`
 * l'incrémente, dans le même `/protocol-change`.
 *
 * Historique :
 *  - v1 (#2) : appairage, heartbeat.
 *  - v2 (#3) : `task.assign` embarque la config de l'agent et le dossier de travail ; cycle de vie
 *    des tâches (`task.started`, `task.rejected`, `task.failed`), `agent.tool_result`, usage.
 *  - v3 (#4) : validation des outils par l'utilisateur. `task.assign.agent.toolApproval` requis ;
 *    `permission.request` enrichie (`taskId`, `toolUseId`, `title`, `expiresAt`…),
 *    `permission.response.message`, nouvel événement `permission.resolved`, `error.requestId`.
 *    Les outils hors `allowedTools` ne sont plus refusés d'office mais soumis à l'utilisateur.
 *  - v4 (#56) : identifiant de tentative `attemptId` (`task.assign` et événements du cycle de vie
 *    `task.started`, `task.rejected`, `task.completed`, `task.failed`) ; nouvel événement
 *    `bridge.snapshot` (sessions en cours, fins récentes rejouées, capacité), émis juste après
 *    `bridge.hello` ; `agent.status.detail` borné (`MAX_ACTIVITY_DETAIL_LENGTH`).
 */
export const PROTOCOL_VERSION = 4;

/** Délai laissé à l'app pour envoyer `app.hello` après l'ouverture de la connexion. */
export const HANDSHAKE_TIMEOUT_MS = 5_000;

/**
 * Période d'émission de `bridge.heartbeat` une fois la session authentifiée. Ici et non dans les
 * contrats : `HEARTBEAT_TIMEOUT_MS` en dérive, et le domaine ne dépend pas des contrats.
 */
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
