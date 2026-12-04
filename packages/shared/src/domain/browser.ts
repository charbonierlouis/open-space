/**
 * Shared kernel — contexte « Navigateur piloté » (#119, #120) : vocabulaire que le web (vue en
 * direct, journal, #121) et le bridge (outils de l'agent, règles de sécurité, flux d'images)
 * nomment à l'identique (voir docs/architecture.md, « Navigateur piloté par les agents (#120) »).
 *
 * Uniquement des types et des constantes : la classification des actions (sensible ou non), la
 * machine à états de la session de navigation et le masquage des URL vivent dans le domaine du
 * bridge (`apps/bridge/src/domain/browser/`).
 */

/**
 * Nom du serveur MCP en processus qui expose les outils du navigateur à l'agent. Il contient `_` :
 * aucun connecteur ne peut le porter (`TOOL_ID_PATTERN` n'en admet pas), et il est distinct du
 * serveur de verdict `open_space` (préfixes `mcp__open_space__` et `mcp__open_space_browser__`
 * disjoints). Ce n'est PAS l'identifiant de l'outil dans le catalogue (`BROWSER_TOOL_ID`).
 */
export const BROWSER_MCP_SERVER_NAME = "open_space_browser";

/**
 * Préfixe des noms complets des outils du navigateur, tels qu'ils apparaissent dans
 * `agent.tool_use.tool` et `permission.request.tool` (`mcp__open_space_browser__click`) : le web
 * s'en sert pour rattacher une demande d'accord à la vue en direct de l'agent.
 */
export const BROWSER_AGENT_TOOL_PREFIX = `mcp__${BROWSER_MCP_SERVER_NAME}__` as const;

/**
 * Outils proposés à l'agent qui a l'outil « Navigateur » dans ses outils effectifs :
 *  - `navigate` : ouvre une URL `http:` / `https:` ;
 *  - `click` : clique sur un élément désigné par sa référence du dernier `snapshot` ;
 *  - `type` : saisit du texte dans un champ (option : valider par Entrée) ;
 *  - `snapshot` : arbre d'accessibilité de la page, de taille limitée, avec les références ;
 *  - `screenshot` : capture de la page (image).
 */
export type BrowserAgentTool = "navigate" | "click" | "type" | "snapshot" | "screenshot";

export const BROWSER_AGENT_TOOLS = [
  "navigate",
  "click",
  "type",
  "snapshot",
  "screenshot",
] as const satisfies readonly BrowserAgentTool[];

/**
 * Sorte d'une entrée du journal des actions : un outil de l'agent, ou `download` (téléchargement
 * déclenché par la page, bloqué sauf accord préalable).
 */
export type BrowserActionKind = BrowserAgentTool | "download";

export const BROWSER_ACTION_KINDS = [
  ...BROWSER_AGENT_TOOLS,
  "download",
] as const satisfies readonly BrowserActionKind[];

/**
 * Raison pour laquelle une action est SENSIBLE (« action sensible »). La politique du bridge en
 * déduit l'issue :
 *  - demande d'accord (`permission.request`) : `form_submit` (envoi de formulaire), `purchase`
 *    (bouton de paiement ou de commande), `download` (lien de téléchargement), `domain_not_allowed`
 *    (domaine hors de la liste autorisée de l'agent) ;
 *  - refus, sans demande : `password_field` (l'agent ne saisit jamais de mot de passe :
 *    l'utilisateur prend la main), `blocked_url` (schéma autre que `http:` / `https:`, ex. `file:`,
 *    `chrome:`, `javascript:`), `file_upload` (aucun outil d'envoi de fichier au MVP : l'utilisateur
 *    prend la main).
 */
export type BrowserSensitiveReason =
  | "form_submit"
  | "purchase"
  | "download"
  | "file_upload"
  | "password_field"
  | "domain_not_allowed"
  | "blocked_url";

export const BROWSER_SENSITIVE_REASONS = [
  "form_submit",
  "purchase",
  "download",
  "file_upload",
  "password_field",
  "domain_not_allowed",
  "blocked_url",
] as const satisfies readonly BrowserSensitiveReason[];

/**
 * Issue d'une action du journal :
 *  - `awaiting_permission` : action sensible, la demande d'accord est en cours (entrée provisoire,
 *    remplacée par une entrée de même `actionId`) ;
 *  - `done` : exécutée ; `failed` : échec technique (élément introuvable, délai…) ;
 *  - `denied` : refusée par l'utilisateur, ou demande expirée / annulée ;
 *  - `refused` : refusée par les règles du bridge, sans demande (mot de passe, URL bloquée…) ;
 *  - `stopped` : interrompue par « Arrêter » ou par la fin de la session.
 */
export type BrowserActionOutcome =
  "awaiting_permission" | "done" | "failed" | "denied" | "refused" | "stopped";

export const BROWSER_ACTION_OUTCOMES = [
  "awaiting_permission",
  "done",
  "failed",
  "denied",
  "refused",
  "stopped",
] as const satisfies readonly BrowserActionOutcome[];

/**
 * État du navigateur de la session d'un agent (« session de navigation ») :
 *  - `idle` : aucun navigateur ouvert (pas encore utilisé dans la session, ou session terminée :
 *    contexte détruit) ;
 *  - `starting` : lancement en cours (première utilisation) ;
 *  - `active` : l'agent pilote ;
 *  - `taken_over` : l'utilisateur a pris la main dans une fenêtre visible sur l'ordinateur ; les
 *    outils du navigateur de l'agent attendent qu'il la rende ;
 *  - `stopped` : arrêté par l'utilisateur (« Arrêter ») ; ne redémarre plus avant la fin de la tâche.
 */
export type BrowserSessionState = "idle" | "starting" | "active" | "taken_over" | "stopped";

export const BROWSER_SESSION_STATES = [
  "idle",
  "starting",
  "active",
  "taken_over",
  "stopped",
] as const satisfies readonly BrowserSessionState[];

/**
 * Domaine autorisé de la liste facultative d'un agent : nom d'hôte en minuscules (IDN en punycode),
 * sans schéma, port, chemin ni joker. Une entrée couvre le domaine et ses sous-domaines
 * (`example.com` couvre `shop.example.com`). Une adresse IPv4 littérale est admise. Règle commune :
 * le web la vérifie à la saisie, le bridge à la réception de `task.assign`. Sans drapeau `g` / `y`.
 */
export const BROWSER_DOMAIN_PATTERN =
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** Longueur maximale d'un domaine autorisé (limite DNS). */
export const MAX_BROWSER_DOMAIN_LENGTH = 253;

/** Nombre maximal de domaines dans la liste autorisée d'un agent. */
export const MAX_BROWSER_ALLOWED_DOMAINS = 50;
