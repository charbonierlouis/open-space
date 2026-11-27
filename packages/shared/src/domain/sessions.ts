/**
 * Shared kernel — contexte « Sessions d'agents » : ce que les deux apps nomment à l'identique à
 * propos de l'exécution d'une tâche par un agent (voir docs/architecture.md).
 */

/** Ce que l'agent est en train de faire, utilisé pour choisir son animation dans la scène 3D. */
export type AgentActivity =
  | "idle"
  | "thinking"
  | "reading"
  | "editing"
  | "running_command"
  | "waiting_permission"
  | "done"
  | "error";

/**
 * Consommation d'une tâche, issue du message `result` du SDK Claude Agent (cumul sur la session).
 * Les compteurs de cache sont distincts des tokens d'entrée facturés plein tarif.
 */
export interface TaskUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadInputTokens: number;
  cacheCreationInputTokens: number;
  /** Coût estimé en dollars US, tel que calculé par le SDK. */
  costUsd: number;
  durationMs: number;
  numTurns: number;
}

/**
 * Nombre maximal de sessions d'agents exécutées en parallèle par défaut. Le bridge le rend
 * configurable via la variable d'environnement `OPEN_SPACE_MAX_CONCURRENT_AGENTS`.
 */
export const DEFAULT_MAX_CONCURRENT_AGENTS = 3;

/**
 * Forme d'un identifiant de modèle du SDK (`claude-sonnet-4-5`, `opus`, `us.anthropic…:0`) : commence
 * par un alphanumérique, jamais une option de CLI. La chaîne vide (modèle par défaut du compte) est
 * acceptée à part, pas par ce motif. Règle commune : le web la vérifie à la création d'un agent
 * (contexte Organisation), le bridge à la réception de `task.assign`. Sans drapeau `g` / `y`.
 */
export const MODEL_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:[\]-]*$/;

/**
 * Forme d'un identifiant de tentative (`attemptId`) : jeton opaque généré par l'app à la
 * réservation d'une tâche (un UUID côté web), transmis dans `task.assign` et renvoyé tel quel par
 * le bridge dans chaque événement du cycle de vie de cette exécution. Il distingue deux exécutions
 * d'une même tâche (doublon de relais, rejeu d'une fin ancienne). Règle commune : le web le génère
 * conforme, le bridge refuse tout `task.assign` dont l'`attemptId` ne correspond pas (`error`,
 * aucune session démarrée). Sans drapeau `g` / `y` : `test` est sans état.
 */
export const ATTEMPT_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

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
