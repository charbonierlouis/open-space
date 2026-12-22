/**
 * Shared kernel — contexte « Organisation », répartition par le CEO (#88) : la décision du CEO,
 * produite par le bridge (session Claude sans aucun outil) et appliquée par le web, que les deux
 * apps nomment et bornent à l'identique (voir docs/architecture.md, « Décision du CEO (#88) »).
 * Uniquement des types et des constantes : la validation (fonctions pures) vit dans le domaine de
 * chaque app, avec ces bornes.
 */
import type { Id } from "./ids";

/**
 * Décision du CEO pour une tâche qui lui est confiée (objet-valeur).
 *  - `assign` : confier la tâche à `agentId`, qui DOIT figurer dans l'équipe transmise par l'app
 *    (`ceo.decide.team`) ; `reformulatedPrompt` (facultatif) : consigne réécrite pour l'agent.
 *  - `hire` : aucun agent de l'équipe ne convient ; `suggestedRole` est le profil à embaucher
 *    (lien vers la boutique côté web). Ce n'est pas un échec.
 * `reason` : justification affichée à l'utilisateur, jamais vide. Tous les textes viennent du
 * modèle : non fiables, affichés en texte brut. Le découpage en sous-tâches est reporté (hors MVP).
 */
export type CeoDecision =
  | { kind: "assign"; agentId: Id; reason: string; reformulatedPrompt?: string }
  | { kind: "hire"; suggestedRole: string; reason: string };

export type CeoDecisionKind = CeoDecision["kind"];

/** Liste exhaustive des sortes de décision, vérifiée à la compilation. */
const CEO_DECISION_KIND_RECORD: Record<CeoDecisionKind, true> = { assign: true, hire: true };
export const CEO_DECISION_KINDS = Object.keys(
  CEO_DECISION_KIND_RECORD,
) as readonly CeoDecisionKind[];

/**
 * Raison d'un échec de décision (`ceo.failed`). Dans tous les cas, la tâche reste au CEO et l'app
 * revient au choix manuel d'un agent, avec un message.
 */
export type CeoFailureReason =
  /** Commande `ceo.decide` mal formée ou hors bornes (aucune session démarrée). */
  | "invalid_request"
  /** Une décision est déjà en cours sur ce bridge : une seule à la fois, pas de file d'attente. */
  | "ceo_busy"
  /**
   * Réponse du modèle hors schéma : sorte inconnue, texte vide ou trop long, ou `agentId` absent
   * de l'équipe transmise.
   */
  | "invalid_decision"
  /** Pas de décision dans les `CEO_DECISION_TIMEOUT_MS` (la session est arrêtée). */
  | "timeout"
  /** Toute autre erreur (SDK, réseau…). */
  | "execution_error"
  /**
   * Claude n'est pas connecté sur l'ordinateur relié (#216), même règle que `TaskFailureReason`.
   * Émise seulement si la version négociée atteint `CLAUDE_LOGIN_PROTOCOL_VERSION` ; sinon
   * `execution_error` (même `message`).
   */
  | "not_signed_in";

/** Liste exhaustive des raisons d'échec, vérifiée à la compilation. */
const CEO_FAILURE_REASON_RECORD: Record<CeoFailureReason, true> = {
  invalid_request: true,
  ceo_busy: true,
  invalid_decision: true,
  timeout: true,
  execution_error: true,
  not_signed_in: true,
};
export const CEO_FAILURE_REASONS = Object.keys(
  CEO_FAILURE_REASON_RECORD,
) as readonly CeoFailureReason[];

/**
 * Forme d'un identifiant de demande de décision (`ceo.decide.requestId`) : jeton opaque généré par
 * l'app (un UUID), renvoyé tel quel dans `ceo.thinking`, `ceo.decided` et `ceo.failed`. Sans
 * drapeau `g` / `y` : `test` est sans état.
 */
export const CEO_REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/** Longueur maximale (`String.length`) de `CeoDecision.reason`, après suppression des espaces. */
export const MAX_CEO_REASON_LENGTH = 500;

/** Longueur maximale de `CeoDecision.suggestedRole` (même borne qu'un rôle d'agent). */
export const MAX_CEO_SUGGESTED_ROLE_LENGTH = 80;

/** Longueur maximale de `CeoDecision.reformulatedPrompt`. */
export const MAX_CEO_REFORMULATED_PROMPT_LENGTH = 8_000;

/** Délai maximal (ms) d'une décision ; au-delà, le bridge arrête la session (`timeout`). */
export const CEO_DECISION_TIMEOUT_MS = 120_000;

/*
 * Discussion avec le CEO (#126, protocole v17) : le navigateur envoie un message (`ceo.message`)
 * avec tout le contexte, le bridge (sans état) répond au fil de l'eau et peut proposer une tâche.
 * Langage ubiquitaire et bornes que le domaine web (`Conversation`, `Message`, `TaskProposal`) et
 * le bridge appliquent à l'identique (voir docs/architecture.md, « Discussion avec le CEO (#126) »).
 */

/** Auteur d'un message de la discussion : l'utilisateur ou le CEO (jamais le « système »). */
export type CeoChatAuthor = "user" | "ceo";

/** Liste exhaustive des auteurs, vérifiée à la compilation. */
const CEO_CHAT_AUTHOR_RECORD: Record<CeoChatAuthor, true> = { user: true, ceo: true };
export const CEO_CHAT_AUTHORS = Object.keys(CEO_CHAT_AUTHOR_RECORD) as readonly CeoChatAuthor[];

/**
 * Proposition de tâche du CEO (objet-valeur), rendue par l'outil interne `propose_task` et affichée
 * en carte « Tâche proposée ». Le bridge ne crée rien : seul le serveur crée la tâche, après un clic
 * de l'utilisateur, par le cas d'usage existant.
 *  - `title` : 1 à `MAX_CEO_PROPOSAL_TITLE_LENGTH` caractères après rognage ;
 *  - `description` : facultative (absente si vide), au plus `MAX_CEO_PROPOSAL_DESCRIPTION_LENGTH` ;
 *  - `agentId` : agent de l'équipe transmise (`ceo.message.context.team`), jamais le CEO ;
 *  - `officeId` : bureau de cet agent (`CeoTeamMember.officeId`), présent dans `context.offices` ;
 *  - `reason` : raison du choix, 1 à `MAX_CEO_REASON_LENGTH` caractères.
 * Tous les textes viennent du modèle : non fiables, neutralisés par le bridge, revalidés par le
 * navigateur et le serveur, affichés en texte brut.
 */
export interface CeoTaskProposal {
  title: string;
  description?: string;
  officeId: Id;
  agentId: Id;
  reason: string;
  /** Absent : c'est une tâche (forme d'avant #223, inchangée). Jamais `"task"` sur le fil. */
  kind?: never;
}

/*
 * Proposition de routine par le CEO (#223, protocole v26) : même mécanique que la proposition de
 * tâche (outil interne `propose_routine`, carte « Routine proposée », rien n'est créé sans clic).
 * Le planning est volontairement limité à trois sortes récurrentes, vérifiables par de simples
 * bornes (ci-dessous) sans analyseur cron ni calcul de fuseau : `once` et `cron` restent réservés
 * à la fenêtre « Routines ». Uniquement des types et des constantes : la validation (fonctions
 * pures) vit dans le domaine du bridge et du web (`validateSchedule`, autorité finale).
 */

/** Heure d'exécution d'une routine proposée, dans le fuseau `CeoRoutineProposal.timeZone`. */
export interface CeoRoutineTime {
  /** Entier de `CEO_ROUTINE_HOUR_MIN` à `CEO_ROUTINE_HOUR_MAX`. */
  hour: number;
  /** Entier de `CEO_ROUTINE_MINUTE_MIN` à `CEO_ROUTINE_MINUTE_MAX`. */
  minute: number;
}

/**
 * Planning d'une routine proposée (objet-valeur), même forme JSON que les sortes homonymes du
 * `RoutineSchedule` du domaine web (copie directe, sans traduction) :
 *  - `daily` : chaque jour à `time` ;
 *  - `weekly` : chaque jour de `days` (entiers de `CEO_ROUTINE_WEEKDAY_MIN` = dimanche à
 *    `CEO_ROUTINE_WEEKDAY_MAX` = samedi, au moins un, doublons tolérés et retirés par le
 *    validateur) à `time` ;
 *  - `monthly` : le jour `dayOfMonth` (`CEO_ROUTINE_DAY_OF_MONTH_MIN` à
 *    `CEO_ROUTINE_DAY_OF_MONTH_MAX`, ramené au dernier jour des mois plus courts) à `time`.
 */
export type CeoRoutineSchedule =
  | { kind: "daily"; time: CeoRoutineTime }
  | { kind: "weekly"; days: number[]; time: CeoRoutineTime }
  | { kind: "monthly"; dayOfMonth: number; time: CeoRoutineTime };

export type CeoRoutineScheduleKind = CeoRoutineSchedule["kind"];

/** Liste exhaustive des sortes de planning proposables, vérifiée à la compilation. */
const CEO_ROUTINE_SCHEDULE_KIND_RECORD: Record<CeoRoutineScheduleKind, true> = {
  daily: true,
  weekly: true,
  monthly: true,
};
export const CEO_ROUTINE_SCHEDULE_KINDS = Object.keys(
  CEO_ROUTINE_SCHEDULE_KIND_RECORD,
) as readonly CeoRoutineScheduleKind[];

/** Bornes (incluses) du planning d'une routine proposée : entiers uniquement. */
export const CEO_ROUTINE_HOUR_MIN = 0;
export const CEO_ROUTINE_HOUR_MAX = 23;
export const CEO_ROUTINE_MINUTE_MIN = 0;
export const CEO_ROUTINE_MINUTE_MAX = 59;
/** 0 = dimanche … 6 = samedi (convention de `Date.getDay` et du domaine web). */
export const CEO_ROUTINE_WEEKDAY_MIN = 0;
export const CEO_ROUTINE_WEEKDAY_MAX = 6;
/** `weekly.days` n'est jamais vide. */
export const MIN_CEO_ROUTINE_WEEKDAYS = 1;
/** Longueur maximale de `weekly.days` sur le fil (borne d'entrée ; plus longue : refusée). */
export const MAX_CEO_ROUTINE_WEEKDAYS = 7;
export const CEO_ROUTINE_DAY_OF_MONTH_MIN = 1;
export const CEO_ROUTINE_DAY_OF_MONTH_MAX = 31;

/**
 * Proposition de routine du CEO (objet-valeur), rendue par l'outil interne `propose_routine` et
 * affichée en carte « Routine proposée ». Seul le serveur crée la routine, après un clic.
 *  - `kind` : toujours `"routine"` (discriminant de `CeoProposal`) ;
 *  - `title` : 1 à `MAX_CEO_PROPOSAL_TITLE_LENGTH` caractères après rognage ;
 *  - `description` : la consigne de chaque exécution, facultative (absente si vide), au plus
 *    `MAX_CEO_PROPOSAL_DESCRIPTION_LENGTH` ;
 *  - `agentId` / `officeId` : mêmes règles que `CeoTaskProposal` (agent de l'équipe transmise,
 *    jamais le CEO, et son bureau) ; le responsable est toujours un agent ;
 *  - `schedule` : `CeoRoutineSchedule`, heures dans le fuseau `timeZone` ;
 *  - `timeZone` : copié par le bridge depuis `ceo.message.context.timeZone`, jamais choisi par le
 *    modèle (forme `CEO_CHAT_TIME_ZONE_PATTERN`) ;
 *  - `reason` : 1 à `MAX_CEO_REASON_LENGTH` caractères.
 * Fin et rattrapage ne sont pas proposés : le serveur applique `endsAt: null` et
 * `missedPolicy: "run_once"`. Textes non fiables, neutralisés, revalidés, affichés en texte brut.
 */
export interface CeoRoutineProposal {
  kind: "routine";
  title: string;
  description?: string;
  officeId: Id;
  agentId: Id;
  schedule: CeoRoutineSchedule;
  timeZone: string;
  reason: string;
}

/**
 * Proposition de recrutement du CEO (objet-valeur, #301), rendue par l'outil interne
 * `propose_recruitment`. Rien n'est créé sans clic.
 *  - `profileId` : un des `ceo.message.context.recruitableProfiles` ;
 *  - `officeId` : un bureau du contexte avec une place libre (`headcount < seats`) ;
 *  - `reason` : 1 à `MAX_CEO_REASON_LENGTH` caractères, texte non fiable.
 */
export interface CeoRecruitmentProposal {
  kind: "recruitment";
  profileId: string;
  officeId: Id;
  reason: string;
}

/**
 * Proposition du CEO : une tâche (sans `kind`, forme d'avant #223), une routine
 * (`kind: "routine"`) ou un recrutement (`kind: "recruitment"`). Une même réponse en porte au plus
 * `MAX_CEO_PROPOSALS_PER_REPLY`, toutes sortes confondues.
 */
export type CeoProposal = CeoTaskProposal | CeoRoutineProposal | CeoRecruitmentProposal;

/** Sorte rappelée dans l'historique (`CeoChatProposalTrace.kind`, `undefined` : tâche). */
export type CeoProposalKind = CeoRoutineProposal["kind"];

/**
 * Suite donnée par l'utilisateur à une proposition, rappelée au CEO dans l'historique
 * (`CeoChatTurn.proposal`) pour qu'il ne repropose pas une tâche déjà créée ou refusée.
 */
export type CeoProposalOutcome = "pending" | "accepted" | "declined";

/** Liste exhaustive des suites d'une proposition, vérifiée à la compilation. */
const CEO_PROPOSAL_OUTCOME_RECORD: Record<CeoProposalOutcome, true> = {
  pending: true,
  accepted: true,
  declined: true,
};
export const CEO_PROPOSAL_OUTCOMES = Object.keys(
  CEO_PROPOSAL_OUTCOME_RECORD,
) as readonly CeoProposalOutcome[];

/**
 * Raison d'un échec de réponse du CEO (`ceo.chat_failed`). Le message de l'utilisateur reste
 * enregistré ; l'app propose de renvoyer. Une proposition invalide n'est PAS un échec : le bridge
 * la refuse au modèle (résultat d'outil en erreur), qui peut corriger ou s'en passer.
 */
export type CeoChatFailureReason =
  /** Commande `ceo.message` mal formée ou hors bornes (aucune session démarrée). */
  | "invalid_request"
  /** Une réponse est déjà en cours pour cette connexion, ou trop de discussions sur ce bridge. */
  | "ceo_busy"
  /** Pas de fin de réponse dans les `CEO_CHAT_TIMEOUT_MS` (la session est arrêtée). */
  | "timeout"
  /** Limite d'utilisation de Claude atteinte pendant la réponse (#15). */
  | "usage_limit"
  /** Toute autre erreur (SDK, réseau…). */
  | "execution_error"
  /**
   * Claude n'est pas connecté sur l'ordinateur relié (#216), même règle que `TaskFailureReason`.
   * L'app propose « Se connecter à Claude », puis de renvoyer le message une fois connecté. Émise
   * seulement si la version négociée atteint `CLAUDE_LOGIN_PROTOCOL_VERSION` ; sinon
   * `execution_error` (même `message`).
   */
  | "not_signed_in"
  /** Réponse arrêtée par l'utilisateur (`ceo.chat_cancel`). */
  | "cancelled";

/** Liste exhaustive des raisons d'échec de la discussion, vérifiée à la compilation. */
const CEO_CHAT_FAILURE_REASON_RECORD: Record<CeoChatFailureReason, true> = {
  invalid_request: true,
  ceo_busy: true,
  timeout: true,
  usage_limit: true,
  execution_error: true,
  not_signed_in: true,
  cancelled: true,
};
export const CEO_CHAT_FAILURE_REASONS = Object.keys(
  CEO_CHAT_FAILURE_REASON_RECORD,
) as readonly CeoChatFailureReason[];

/** Longueur maximale (`String.length`) du message de l'utilisateur (`ceo.message.message`). */
export const MAX_CEO_CHAT_MESSAGE_LENGTH = 2_000;

/**
 * Longueur maximale de la réponse complète du CEO (`ceo.done.text`, texte neutralisé). Au-delà, le
 * bridge arrête la session et rend le début avec `truncated: true`. Réponses courtes par consigne.
 */
export const MAX_CEO_REPLY_LENGTH = 3_000;

/**
 * Longueur maximale (`String.length`) d'un morceau de réponse (`ceo.delta.text`). Le bridge découpe
 * aux frontières de points de code, jamais au milieu d'un marqueur `[U+XXXX]`.
 */
export const MAX_CEO_DELTA_LENGTH = 1_000;

/**
 * Taille maximale (octets UTF-8 du JSON) d'une commande `ceo.message`, sous la limite des messages
 * du bridge (au-delà de laquelle il fermerait la connexion) : au-delà, `ceo.chat_failed`
 * (`invalid_request`). Le navigateur s'y tient en retirant d'abord les plus anciens messages de
 * l'historique, puis les tâches terminées (avec `tasksTruncated`).
 */
export const MAX_CEO_CHAT_COMMAND_BYTES = 768 * 1024;

/** Longueur maximale du texte d'un message de l'historique (`CeoChatTurn.text`, tout auteur). */
export const MAX_CEO_CHAT_TURN_LENGTH = 3_000;

/**
 * Nombre maximal de messages de l'historique transmis (`ceo.message.history`, les plus récents) :
 * borne de la fenêtre de contexte du domaine web, qui peut en envoyer moins.
 */
export const MAX_CEO_CHAT_HISTORY_MESSAGES = 12;

/** Longueur maximale du résumé des messages plus anciens (`ceo.message.summary`). */
export const MAX_CEO_CHAT_SUMMARY_LENGTH = 2_000;

/** Nombre maximal de bureaux dans `ceo.message.context.offices`. */
export const MAX_CEO_CHAT_OFFICES = 100;

/** Nombre maximal de tâches dans `ceo.message.context.tasks` (au-delà : `tasksTruncated`). */
export const MAX_CEO_CHAT_TASKS = 200;

/** Nombre maximal de routines dans `ceo.message.context.routines` (au-delà : `routinesTruncated`). */
export const MAX_CEO_CHAT_ROUTINES = 50;

/** Nombre maximal de profils dans `ceo.message.context.recruitableProfiles`. */
export const MAX_CEO_CHAT_RECRUITABLE_PROFILES = 100;

/** Longueur maximale d'un `profileId` (même borne que l'API d'embauche du web). */
export const MAX_CEO_PROFILE_ID_LENGTH = 200;

/** Longueur maximale de `CeoTaskProposal.title` (borne du titre d'une tâche côté web). */
export const MAX_CEO_PROPOSAL_TITLE_LENGTH = 200;

/** Longueur maximale de `CeoTaskProposal.description`. */
export const MAX_CEO_PROPOSAL_DESCRIPTION_LENGTH = 4_000;

/** Nombre maximal de propositions par réponse : un message porte au plus une proposition. */
export const MAX_CEO_PROPOSALS_PER_REPLY = 1;

/** Délai maximal (ms) d'une réponse ; au-delà, le bridge arrête la session (`timeout`). */
export const CEO_CHAT_TIMEOUT_MS = 120_000;

/**
 * Forme du fuseau horaire de l'utilisateur (`ceo.message.context.timeZone`, nom IANA tel que
 * `Europe/Paris`) : lettres, chiffres, `_`, `+`, `-` et `/`, 64 au plus. Sans drapeau `g` / `y`.
 */
export const CEO_CHAT_TIME_ZONE_PATTERN = /^[A-Za-z0-9_+\-/]{1,64}$/;
