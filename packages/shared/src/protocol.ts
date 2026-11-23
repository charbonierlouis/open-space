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
 *  5. Juste après `bridge.hello`, le bridge renvoie à cette seule connexion chaque
 *     `permission.request` encore en attente (même `requestId`, même `expiresAt`) : un onglet
 *     rechargé ou rouvert retrouve les demandes en cours.
 *
 * Les événements sont diffusés à toutes les connexions authentifiées (plusieurs onglets).
 *
 * Avant `bridge.hello`, le bridge n'émet rien d'autre que `bridge.rejected` : aucune information
 * (version, agents…) ne fuit vers un client non authentifié.
 */
import type { Agent, AgentActivity, Id, TaskUsage } from "./models";

/**
 * Historique :
 *  - v1 (#2) : appairage, heartbeat.
 *  - v2 (#3) : `task.assign` embarque la config de l'agent et le dossier de travail ; cycle de vie
 *    des tâches (`task.started`, `task.rejected`, `task.failed`), `agent.tool_result`, usage.
 *  - v3 (#4) : validation des outils par l'utilisateur. `task.assign.agent.toolApproval` requis ;
 *    `permission.request` enrichie (`taskId`, `toolUseId`, `title`, `expiresAt`…),
 *    `permission.response.message`, nouvel événement `permission.resolved`, `error.requestId`.
 *    Les outils hors `allowedTools` ne sont plus refusés d'office mais soumis à l'utilisateur.
 */
export const PROTOCOL_VERSION = 3;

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

/**
 * Nombre maximal de sessions d'agents exécutées en parallèle par défaut. Le bridge le rend
 * configurable via la variable d'environnement `OPEN_SPACE_MAX_CONCURRENT_AGENTS`.
 */
export const DEFAULT_MAX_CONCURRENT_AGENTS = 3;

/**
 * Longueur maximale (en `String.length`) de tout texte libre transporté dans un événement :
 * `agent.message.text`, `agent.tool_result.content`, `task.completed.result`, `task.failed.message`,
 * `permission.request.detail` et chaque chaîne contenue (récursivement) dans `agent.tool_use.input`
 * et `permission.request.input`. Au-delà, le bridge coupe
 * le texte à cette longueur et positionne `truncated: true` sur l'événement. L'app n'a donc jamais
 * besoin de se protéger contre un événement démesuré, et ne doit pas supposer recevoir le texte
 * intégral (les fichiers complets restent dans le dossier de travail).
 */
export const MAX_EVENT_TEXT_LENGTH = 8_000;

/**
 * Délai laissé à l'utilisateur pour répondre à une `permission.request`. Au-delà, le bridge refuse
 * l'outil à l'agent (qui poursuit sa tâche avec ce refus) et diffuse `permission.resolved` avec
 * `outcome: "timeout"`.
 */
export const PERMISSION_TIMEOUT_MS = 5 * 60_000;

/** Longueur maximale de `permission.request.title` (une seule ligne, coupée par le bridge). */
export const MAX_PERMISSION_TITLE_LENGTH = 200;

/**
 * Longueur maximale de `permission.response.message` (raison du refus transmise à l'agent). Le
 * bridge coupe au-delà.
 */
export const MAX_PERMISSION_MESSAGE_LENGTH = 2_000;

/**
 * Configuration d'agent transmise avec chaque `task.assign`. Le bridge est sans état (pas de base
 * de données de son côté) : il ne connaît un agent que par ce que l'app lui envoie.
 *  - `systemPrompt` : ajouté au prompt système de la session Claude.
 *  - `allowedTools` : outils exécutés sans demande (noms d'outils du SDK, ex. `"Read"`, `"Edit"`,
 *    `"Bash"`). Ce sont des noms d'outils seulement (`[A-Za-z0-9_]+`, pas de règles du type
 *    `Bash(*)`). Le bridge n'utilise jamais un mode de contournement des permissions.
 *  - `toolApproval` : sort des autres outils (voir `ToolApprovalPolicy`). Ordre de décision du
 *    bridge pour chaque appel d'outil (y compris ceux des sous-agents) :
 *      1. outil fichier (Read, Write, Edit, MultiEdit, NotebookEdit, Glob, Grep, LS) visant un
 *         chemin hors du dossier de travail de la tâche : refus définitif, jamais soumis ;
 *      2. outil dans `allowedTools`, ou dans `READ_ONLY_TOOLS` avec `auto_read_only` : exécuté ;
 *      3. sinon : `permission.request`, l'outil n'est exécuté que sur `permission.response` avec
 *         `allow: true`.
 *    Un outil Bash approuvé dispose des droits complets de l'utilisateur (sandbox : issue #21).
 *  - `model` : identifiant de modèle du SDK (`[A-Za-z0-9._:[\]-]`, commence par un alphanumérique) ; chaîne vide = modèle par défaut du compte.
 */
export type AgentSessionConfig = Pick<
  Agent,
  "id" | "name" | "systemPrompt" | "allowedTools" | "toolApproval" | "model"
>;

/** Raison typée du refus d'un `task.assign` (aucune session n'a été démarrée). */
export type TaskRejectionReason =
  /** L'agent exécute déjà une tâche : une seule tâche à la fois par agent, pas de file d'attente. */
  | "agent_busy"
  /** Une tâche portant ce `taskId` est déjà en cours (sur cet agent ou un autre). */
  | "task_already_running"
  /** `DEFAULT_MAX_CONCURRENT_AGENTS` (ou la limite configurée) sessions sont déjà actives. */
  | "capacity_reached"
  /** `workingDirectory` hors de la racine autorisée, inexistant ou n'étant pas un dossier. */
  | "invalid_working_directory";

/** Raison de l'échec d'une tâche démarrée (après `task.started`). */
export type TaskFailureReason =
  /** Interrompue par `agent.interrupt`. */
  | "interrupted"
  /** Nombre maximal de tours atteint par la session. */
  | "max_turns"
  /** Toute autre erreur pendant l'exécution (SDK, réseau, authentification Claude…). */
  | "execution_error";

/**
 * Issue d'une `permission.request` :
 *  - `allowed` / `denied` : réponse de l'utilisateur (`permission.response`) ;
 *  - `timeout` : pas de réponse dans les `PERMISSION_TIMEOUT_MS` (l'agent reçoit un refus) ;
 *  - `cancelled` : la demande n'a plus d'objet (tâche interrompue ou terminée, arrêt du bridge,
 *    annulation par le SDK) ; l'agent reçoit un refus s'il attend encore.
 */
export type PermissionOutcome = "allowed" | "denied" | "timeout" | "cancelled";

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
  /**
   * Changement d'activité d'un agent (animation 3D). `taskId` est présent tant qu'une tâche est
   * en cours. En fin de tâche, le bridge émet `done` (succès), `error` (échec) ou `idle`
   * (interruption) ; dans tous les cas l'agent est de nouveau disponible.
   * `waiting_permission` (avec `detail` = `permission.request.title`) tant qu'au moins une demande
   * de l'agent est en attente ; à la dernière résolution, retour à l'activité de l'outil approuvé
   * (`allowed`) ou à `thinking` (`denied`, `timeout`) ; pour `cancelled`, ce sont les événements de
   * fin de tâche qui donnent le statut final.
   */
  | { type: "agent.status"; agentId: Id; activity: AgentActivity; detail?: string; taskId?: Id }
  /**
   * L'agent appelle un outil. `toolUseId` (identifiant du bloc `tool_use` du SDK) permet de
   * corréler avec `agent.tool_result`. Chaînes de `input` tronquées (voir `MAX_EVENT_TEXT_LENGTH`).
   */
  | {
      type: "agent.tool_use";
      agentId: Id;
      taskId: Id;
      toolUseId: string;
      tool: string;
      input: unknown;
      truncated: boolean;
    }
  /** Résultat d'un appel d'outil, contenu aplati en texte puis tronqué. */
  | {
      type: "agent.tool_result";
      agentId: Id;
      taskId: Id;
      toolUseId: string;
      isError: boolean;
      content: string;
      truncated: boolean;
    }
  /** Texte produit par l'agent (blocs `text` des messages assistant ; la réflexion n'est pas transmise). */
  | { type: "agent.message"; agentId: Id; taskId: Id; text: string; truncated: boolean }
  /**
   * L'agent veut exécuter un outil soumis à validation (voir `AgentSessionConfig.toolApproval`) ;
   * sa session est suspendue jusqu'à la résolution. Précédée de `agent.status` avec
   * `activity: "waiting_permission"`. Se termine toujours par exactement un `permission.resolved`
   * portant le même `requestId`. Plusieurs demandes d'un même agent peuvent être en attente
   * simultanément (appels d'outils parallèles).
   *  - `requestId` : identifiant aléatoire non devinable, généré par le bridge.
   *  - `toolUseId` : identifiant de l'appel d'outil du SDK ; correspond en général à un
   *    `agent.tool_use` déjà émis (pas garanti : le SDK peut demander avant que le bloc ne soit
   *    relayé, et un outil appelé par un sous-agent n'est jamais relayé).
   *  - `title` : phrase courte lisible, sur une ligne (ex. « Exécuter : ls -la »), au plus
   *    `MAX_PERMISSION_TITLE_LENGTH` caractères.
   *  - `detail` : précision facultative. Bash : la commande (coupée au milieu, début + fin, si
   *    elle est trop longue) puis « Description de l'agent : … » ; autres outils : chemin ou URL.
   *  - `input` : entrée de l'outil, chaînes tronquées (`truncated`, voir `MAX_EVENT_TEXT_LENGTH`).
   *    C'est l'entrée intégrale, non tronquée, qui sera exécutée en cas d'accord.
   *  - `truncated` : `true` si quoi que ce soit a été omis (`title`, `detail` ou `input`). L'UI
   *    DOIT alors l'afficher de façon bien visible avant de permettre d'accepter : l'utilisateur
   *    approuverait sinon une action dont il ne voit pas l'intégralité.
   *  - `title` et `detail` (comme `input`) viennent du modèle : texte non fiable, à afficher en
   *    texte brut (jamais interprété comme HTML ou Markdown). Le bridge y remplace les caractères
   *    de contrôle et de direction par un marqueur visible `[U+XXXX]`.
   *  - `expiresAt` : horodatage (ms depuis l'epoch, horloge du bridge, qui est la machine du
   *    navigateur) au-delà duquel la demande expire (`PERMISSION_TIMEOUT_MS`).
   */
  | {
      type: "permission.request";
      requestId: Id;
      agentId: Id;
      taskId: Id;
      toolUseId: string;
      tool: string;
      title: string;
      detail?: string;
      input: unknown;
      truncated: boolean;
      expiresAt: number;
    }
  /**
   * Fin d'une `permission.request`, diffusée à toutes les connexions (chaque onglet ferme sa
   * modale). En cas d'interruption ou de fin de tâche, les `permission.resolved` (`cancelled`)
   * sont émis avant `task.failed` / `task.completed`.
   */
  | {
      type: "permission.resolved";
      requestId: Id;
      agentId: Id;
      taskId: Id;
      outcome: PermissionOutcome;
    }
  /**
   * Le `task.assign` est accepté et la session démarre. Émis avant tout autre événement de la
   * tâche. Toute tâche démarrée se termine par exactement un `task.completed` ou `task.failed`.
   */
  | { type: "task.started"; taskId: Id; agentId: Id }
  /** Le `task.assign` est refusé : aucune session démarrée, l'état de l'agent est inchangé. */
  | { type: "task.rejected"; taskId: Id; agentId: Id; reason: TaskRejectionReason; message: string }
  /** Fin réussie : `result` est la réponse finale de l'agent (tronquée). */
  | {
      type: "task.completed";
      taskId: Id;
      agentId: Id;
      result: string;
      truncated: boolean;
      usage: TaskUsage;
    }
  /** Fin en échec. `usage` est absent si le SDK n'a pas pu le fournir (ex. interruption précoce). */
  | {
      type: "task.failed";
      taskId: Id;
      agentId: Id;
      reason: TaskFailureReason;
      message: string;
      usage?: TaskUsage;
    }
  /**
   * Erreur non rattachée au cycle de vie d'une tâche : commande invalide, commande non
   * applicable (ex. `agent.interrupt` sur un agent sans tâche, avec `agentId`)… `agentId` /
   * `taskId` sont renseignés lorsque la commande fautive permet de les identifier. `requestId` :
   * `permission.response` portant un identifiant inconnu ou déjà résolu (la première réponse
   * l'emporte ; les suivantes reçoivent cette erreur).
   */
  | { type: "error"; message: string; agentId?: Id; taskId?: Id; requestId?: Id };

/** Commandes envoyées par l'app vers le bridge (non fiables côté bridge : toujours valider). */
export type AppCommand =
  | { type: "app.hello"; protocolVersion: number; token: string }
  /**
   * Confie une tâche à un agent. Réponse : `task.started` puis un flux d'événements terminé par
   * `task.completed` / `task.failed`, ou bien `task.rejected`. Une seule tâche par agent, pas de
   * file d'attente : l'app réessaie elle-même plus tard si elle le souhaite.
   *
   * Contrat de sécurité sur `workingDirectory` (valeur NON fiable, venant de l'app) :
   *  - le bridge a une racine autorisée, `OPEN_SPACE_WORKSPACE_ROOT` (défaut documenté par le
   *    bridge, jamais `/` ni le dossier personnel entier) ;
   *  - il résout `workingDirectory` par rapport à cette racine (chemin relatif ou absolu), suit
   *    les liens symboliques (`realpath`) et exige que le résultat soit la racine ou un
   *    descendant, existant et de type dossier ;
   *  - sinon : `task.rejected` avec `reason: "invalid_working_directory"`, sans démarrer de session.
   * Le chemin effectif n'est pas renvoyé dans `message` s'il est hors racine (pas de fuite
   * d'information sur le système de fichiers).
   */
  | {
      type: "task.assign";
      taskId: Id;
      agent: AgentSessionConfig;
      /** Dossier de travail de la session (`cwd`), typiquement `Office.workingDirectory`. */
      workingDirectory: string;
      prompt: string;
    }
  /**
   * Interrompt la tâche en cours de l'agent ; elle se termine par `task.failed` avec
   * `reason: "interrupted"`. Sans tâche en cours : `error` avec `agentId`.
   */
  | { type: "agent.interrupt"; agentId: Id }
  /**
   * Réponse de l'utilisateur à une `permission.request`. `message` (facultatif, coupé à
   * `MAX_PERMISSION_MESSAGE_LENGTH`) : raison du refus transmise à l'agent, ignorée si
   * `allow: true`. L'accord ne vaut que pour cet appel d'outil (pas de « toujours autoriser »).
   * Identifiant inconnu ou déjà résolu : `error` avec `requestId`.
   */
  | { type: "permission.response"; requestId: Id; allow: boolean; message?: string };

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
  "agent.tool_result": true,
  "agent.message": true,
  "permission.request": true,
  "permission.resolved": true,
  "task.started": true,
  "task.rejected": true,
  "task.completed": true,
  "task.failed": true,
  error: true,
};
export const BRIDGE_EVENT_TYPES = Object.keys(
  BRIDGE_EVENT_TYPE_RECORD,
) as readonly BridgeEventType[];
