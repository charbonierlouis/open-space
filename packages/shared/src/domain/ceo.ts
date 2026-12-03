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
  /** Toute autre erreur (SDK, réseau, authentification Claude…). */
  | "execution_error";

/** Liste exhaustive des raisons d'échec, vérifiée à la compilation. */
const CEO_FAILURE_REASON_RECORD: Record<CeoFailureReason, true> = {
  invalid_request: true,
  ceo_busy: true,
  invalid_decision: true,
  timeout: true,
  execution_error: true,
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
