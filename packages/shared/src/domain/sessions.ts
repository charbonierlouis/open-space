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
 * Défaut du réglage « agents au travail en même temps » d'une entreprise (#396), appliqué par le
 * serveur à la répartition. Distinct de `DEFAULT_BRIDGE_CAPACITY`.
 */
export const DEFAULT_AGENT_LIMIT = 3;

/**
 * Capacité par défaut de l'ordinateur relié : nombre maximal de sessions d'agents simultanées que le
 * bridge accepte et annonce, configurable par `OPEN_SPACE_MAX_CONCURRENT_AGENTS`. C'est un plafond
 * local : le réglage de l'entreprise, plus bas par défaut, décide du nombre d'agents lancés.
 */
export const DEFAULT_BRIDGE_CAPACITY = 10;

/**
 * Forme d'un identifiant de modèle du SDK (`claude-sonnet-4-5`, `opus`, `us.anthropic…:0`) : commence
 * par un alphanumérique, jamais une option de CLI. La chaîne vide (modèle par défaut du compte) est
 * acceptée à part, pas par ce motif. Règle commune : le web la vérifie à la création d'un agent
 * (contexte Organisation), le bridge à la réception de `task.assign`. Sans drapeau `g` / `y`.
 */
export const MODEL_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:[\]-]*$/;

/**
 * Alias de modèle (#125) : nom stable d'une famille de modèles Claude, que le SDK résout vers la
 * dernière version accessible au compte. Seuls choix proposés à l'utilisateur pour un agent (avec
 * le modèle par défaut du compte, stocké `""`) ; jamais un identifiant de version. Chaque alias est
 * conforme à `MODEL_ID_PATTERN`. `Agent.model` reste une chaîne : un identifiant quelconque déjà
 * enregistré continue de fonctionner (« Modèle personnalisé »).
 */
export const MODEL_ALIASES = ["haiku", "sonnet", "opus"] as const;
export type ModelAlias = (typeof MODEL_ALIASES)[number];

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
  /** `DEFAULT_BRIDGE_CAPACITY` (ou la limite configurée) sessions sont déjà actives. */
  | "capacity_reached"
  /** `workingDirectory` hors de la racine autorisée, inexistant ou n'étant pas un dossier. */
  | "invalid_working_directory";

/** Raison de l'échec d'une tâche démarrée (après `task.started`). */
export type TaskFailureReason =
  /** Interrompue par `agent.interrupt`. */
  | "interrupted"
  /** Nombre maximal de tours atteint par la session. */
  | "max_turns"
  /**
   * Toute autre erreur pendant l'exécution (SDK, réseau…). Couvre aussi l'authentification Claude
   * et la limite d'utilisation face à un pair qui ne connaît pas `not_signed_in` / `usage_limit`.
   */
  | "execution_error"
  /**
   * Limite d'utilisation de l'abonnement Claude atteinte (#15) : ce n'est pas un échec du travail,
   * la tâche reprendra après la remise à zéro (voir `ClaudeUsage`). Émise seulement si la version
   * négociée atteint `CLAUDE_USAGE_PROTOCOL_VERSION` ; sinon `execution_error`.
   */
  | "usage_limit"
  /**
   * Claude n'est pas connecté sur l'ordinateur relié (#216) : identifiants absents, expirés ou
   * refusés (« not logged in », « invalid api key »…), reconnus par une règle du domaine du bridge.
   * C'est un échec (la tâche ne reprend pas seule), que l'utilisateur lève par « Se connecter à
   * Claude » (`claude.login`) puis en relançant. Émise seulement si la version négociée atteint
   * `CLAUDE_LOGIN_PROTOCOL_VERSION` ; sinon `execution_error` (même `message`).
   */
  | "not_signed_in";

/** Liste exhaustive des raisons d'échec d'une tâche, vérifiée à la compilation. */
const TASK_FAILURE_REASON_RECORD: Record<TaskFailureReason, true> = {
  interrupted: true,
  max_turns: true,
  execution_error: true,
  usage_limit: true,
  not_signed_in: true,
};
export const TASK_FAILURE_REASONS = Object.keys(
  TASK_FAILURE_REASON_RECORD,
) as readonly TaskFailureReason[];

/**
 * Raison de l'échec du lancement de la connexion à Claude (#216, `claude.login_failed`). Aucun
 * terminal n'a été ouvert ; l'utilisateur peut réessayer.
 *  - `binary_not_found` : aucun binaire Claude utilisable (ni `claudeExecutable` configuré, ni
 *    binaire du paquet SDK propre à la plateforme) ; il faut réinstaller les dépendances.
 *  - `no_terminal` : aucun terminal du système n'a pu être ouvert (Linux sans émulateur connu,
 *    lancement refusé…) ; le site affiche la commande à lancer à la main.
 * Valeur NON fiable côté web : une valeur hors union est lue comme `no_terminal` (repli le plus
 * prudent : l'instruction manuelle).
 */
export type ClaudeLoginFailureReason = "binary_not_found" | "no_terminal";

/** Liste exhaustive des raisons d'échec du lancement de la connexion, vérifiée à la compilation. */
const CLAUDE_LOGIN_FAILURE_REASON_RECORD: Record<ClaudeLoginFailureReason, true> = {
  binary_not_found: true,
  no_terminal: true,
};
export const CLAUDE_LOGIN_FAILURE_REASONS = Object.keys(
  CLAUDE_LOGIN_FAILURE_REASON_RECORD,
) as readonly ClaudeLoginFailureReason[];

/**
 * Sorte d'étape confiée par `task.assign` (#72), même vocabulaire que `WorkflowStep["type"]` côté
 * web : `work` (étape de travail, se termine par un résultat libre) ou `check` (étape de contrôle :
 * relecture, sécurité, tests…, se termine en plus par un verdict `StepVerdict`). Jamais « review » :
 * ce terme désigne la relecture humaine d'une tâche (statut `review`, `approve` / `rework`).
 */
export type StepKind = "work" | "check";

/** Sorte d'étape d'une affectation qui n'en précise pas (tâche hors workflow). */
export const DEFAULT_STEP_KIND = "work" satisfies StepKind;

/** Liste exhaustive des sortes d'étape, vérifiée à la compilation. */
const STEP_KIND_RECORD: Record<StepKind, true> = { work: true, check: true };
export const STEP_KINDS = Object.keys(STEP_KIND_RECORD) as readonly StepKind[];

/** Issue d'une étape de contrôle : `ok` (« c'est bon ») ou `ko` (« ce n'est pas bon »). */
export type StepOutcome = "ok" | "ko";

/** Liste exhaustive des issues d'un contrôle, vérifiée à la compilation. */
const STEP_OUTCOME_RECORD: Record<StepOutcome, true> = { ok: true, ko: true };
export const STEP_OUTCOMES = Object.keys(STEP_OUTCOME_RECORD) as readonly StepOutcome[];

/**
 * Verdict d'une étape de contrôle (objet-valeur, #72), rendu par l'agent via l'outil de verdict
 * que le bridge ne lui propose que pour une étape `check`, puis validé par le bridge.
 *  - `outcome` : `ok` ou `ko`.
 *  - `comment` : justification ou remarques à corriger. Non vide, rogné, au plus
 *    `MAX_STEP_VERDICT_COMMENT_LENGTH` caractères (jamais coupé : un commentaire trop long est
 *    refusé à l'agent, qui doit le raccourcir). Retours à la ligne `\n` conservés ; les autres
 *    caractères de contrôle et de direction sont remplacés par `[U+XXXX]`. Texte venant du modèle :
 *    non fiable, affiché en texte brut, et neutralisé (marqueurs de bloc) avant d'entrer dans un
 *    prompt.
 *  - `missing` : `true` si l'agent n'a rendu aucun verdict valide avant la fin de sa session ; le
 *    bridge produit alors `{ outcome: "ko", comment: MISSING_VERDICT_COMMENT, missing: true }`.
 *    Un verdict manquant n'est JAMAIS un OK (invariant porté par le type).
 */
export type StepVerdict =
  | { outcome: "ok"; comment: string; missing: false }
  | { outcome: "ko"; comment: string; missing: boolean };

/** Longueur maximale (`String.length`, après neutralisation) de `StepVerdict.comment`. */
export const MAX_STEP_VERDICT_COMMENT_LENGTH = 4_000;

/**
 * Commentaire du verdict produit par le bridge quand une étape de contrôle se termine sans verdict
 * valide (`missing: true`). Le web l'utilise aussi s'il reçoit la fin d'une étape de contrôle sans
 * verdict (bridge défaillant) : même texte des deux côtés.
 */
export const MISSING_VERDICT_COMMENT =
  "Verdict manquant : l'étape de contrôle s'est terminée sans rendre de verdict valide.";
