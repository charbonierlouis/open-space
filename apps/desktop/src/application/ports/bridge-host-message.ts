// Messages que l'hôte du bridge (processus utilitaire) envoie à la coque. Ce n'est PAS le protocole
// web ↔ bridge (`@open-space/shared/contracts`) : c'est un échange interne, propre à la coque.

import type { ConsentAnswer, ConsentPrompt } from "./consent-presenter";

import type { ClaudeSignInStatus } from "../../domain/shell-state";
import type { AppUpdatePreparation } from "./app-updater";

export type BridgeHostMessage =
  /** Le serveur WebSocket écoute (la coque vérifie que l'adresse est la boucle locale). */
  | { type: "listening"; host: string; port: number }
  /** Le bridge n'a pas pu démarrer ou s'est arrêté sur une erreur. */
  | { type: "failed"; message: string }
  /** Nouveau code d'appairage à afficher dans le menu. */
  | { type: "pairing-code"; code: string; expiresAt: number }
  /** Trop d'essais de code : plus aucun code n'est accepté avant `until` (ms depuis l'epoch). */
  | { type: "pairing-locked"; until: number }
  /** Nombre de pages web reliées. */
  | { type: "linked-pages"; count: number }
  /** Le SDK a refusé l'authentification : la session Claude a expiré. */
  | { type: "claude-session-expired" }
  /** Le SDK a refusé la clé API (#157) : `/login` n'y peut rien, il ne faut pas le proposer. */
  | { type: "claude-api-key-rejected" }
  /** Résultat d'un contrôle de la session Claude (#157) ; un résultat inconnu n'est pas envoyé. */
  | { type: "claude-sign-in"; status: ClaudeSignInStatus }
  /** Ligne de journal à consigner dans le fichier des journaux. */
  | { type: "log"; level: "info" | "error"; line: string }
  /** Arrêt propre terminé (sessions d'agents interrompues, serveur fermé). */
  | { type: "stopped" }
  /** Réponse à `issue-link-code` (#80) : code de lien à usage unique. Ne jamais le journaliser. */
  | { type: "link-code"; requestId: number; code: string; expiresAt: number }
  /** Réponse à `issue-link-code` : refus (verrouillage, ou bridge pas encore prêt avec `null`). */
  | { type: "link-code-refused"; requestId: number; lockedUntil: number | null }
  /**
   * Accord local demandé (#156) : la coque l'affiche et répond par `consent-response`. L'hôte n'en
   * émet qu'un à la fois. Le texte du `prompt` ne porte jamais de secret.
   */
  | { type: "consent-request"; requestId: number; prompt: ConsentPrompt }
  /** La demande `requestId` n'a plus lieu d'être (délai dépassé, bridge arrêté) : fermer l'affichage. */
  | { type: "consent-cancel"; requestId: number }
  /** Mise à jour de l'application demandée depuis le site (#155) : chercher et télécharger. */
  | { type: "update-prepare"; requestId: number }
  /** Installer la mise à jour préparée : la coque arrête le bridge puis redémarre l'application. */
  | { type: "update-install" }
  /** Réponse à `query-running-agents` (#81) : nombre d'agents au travail. */
  | { type: "running-agents"; requestId: number; count: number };

/** Messages que la coque envoie à l'hôte. */
export type ShellToHostMessage =
  | { type: "stop" }
  /** Demande d'un code de lien ; la réponse reprend `requestId`. */
  | { type: "issue-link-code"; requestId: number }
  /** Demande un contrôle de la session Claude (#157) ; le résultat revient en `claude-sign-in`. */
  | { type: "check-claude-sign-in" }
  /** Réponse à `consent-request` ; porte un secret si l'utilisateur en a saisi un : jamais journalisé. */
  | { type: "consent-response"; requestId: number; decision: ConsentAnswer }
  /** Avancement du téléchargement d'une mise à jour (#155), entier de 0 à 100. */
  | { type: "update-progress"; requestId: number; percent: number }
  /** Résultat de `update-prepare` (#155). */
  | { type: "update-prepared"; requestId: number; result: AppUpdatePreparation }
  /** Combien d'agents travaillent ? (#81) La réponse reprend `requestId`. */
  | { type: "query-running-agents"; requestId: number };
