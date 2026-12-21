/**
 * Shared kernel — connecteurs Claude Code (#290, protocole v27). Depuis #290, Claude Code (CLI) est
 * la seule source des connecteurs MCP d'Open Space : les serveurs de portée `user`
 * (`~/.claude.json`), ceux du compte claude.ai et ceux gérés par l'organisation, tels que les voit le
 * binaire Claude du bridge (`mcpServerStatus()` du SDK). Le site les liste (`connectors.list`), en
 * ajoute (`connector.add`, après accord LOCAL), lance leur connexion (`connector.login`, qui exécute
 * `claude mcp login`) et en retire (`connector.remove`, après accord local) ; le bridge ne gère plus
 * aucun OAuth, clé ni coffre pour eux. Tout agent a accès à tous les connecteurs (« tout pour tous »).
 *
 * Vocabulaire, bornes et règles pures que le web et le bridge appliquent à l'identique (voir
 * docs/architecture.md, « Connecteurs : Claude Code seule source (#290, v27) »). Aucun type de ce
 * fichier ne porte de secret : ni argument de commande, ni en-tête, ni variable d'environnement.
 */

/**
 * Portée d'un connecteur listé, décidée par le bridge sur le champ `source` du SDK, jamais sur le nom
 * (D1) :
 *  - `user` : `~/.claude.json` de l'utilisateur ; se connecte et se retire depuis Open Space ;
 *  - `claudeai` : connecteur du compte claude.ai ; se connecte, mais se retire sur claude.ai
 *    (Paramètres → Connecteurs) ;
 *  - `managed` : géré par l'organisation (`managed` ou `enterprise` du SDK) ; lecture seule.
 * Jamais listés : `project`, `local`, `dynamic`, `agent`, les serveurs internes (`sdk`), ceux des
 * plugins (`plugin`), toute source inconnue, et un serveur dont le nom normalisé est réservé
 * (`isInternalMcpServerName`).
 */
export type ClaudeConnectorScope = "user" | "claudeai" | "managed";

const CLAUDE_CONNECTOR_SCOPE_RECORD: Record<ClaudeConnectorScope, true> = {
  user: true,
  claudeai: true,
  managed: true,
};
/** Portées, dans l'ordre d'affichage. */
export const CLAUDE_CONNECTOR_SCOPES = Object.keys(
  CLAUDE_CONNECTOR_SCOPE_RECORD,
) as readonly ClaudeConnectorScope[];

/**
 * État d'un connecteur, normalisé depuis le `status` du SDK (`needs-auth` → `needs_auth`) :
 *  - `connected` : chargé, ses outils sont disponibles pour les agents ;
 *  - `needs_auth` : authentification requise (« Se connecter » lance `claude mcp login`) ;
 *  - `failed` : échec du démarrage ou de la connexion (jeton expiré compris pour HTTP / SSE) ;
 *  - `pending` : démarrage en cours au moment de la lecture ;
 *  - `disabled` : désactivé dans Claude Code.
 */
export type ClaudeConnectorStatus = "connected" | "needs_auth" | "failed" | "pending" | "disabled";

const CLAUDE_CONNECTOR_STATUS_RECORD: Record<ClaudeConnectorStatus, true> = {
  connected: true,
  needs_auth: true,
  failed: true,
  pending: true,
  disabled: true,
};
export const CLAUDE_CONNECTOR_STATUSES = Object.keys(
  CLAUDE_CONNECTOR_STATUS_RECORD,
) as readonly ClaudeConnectorStatus[];

/**
 * Transport d'un connecteur listé : commande locale (`stdio`), serveur distant (`http`, `sse`) ou
 * connecteur du compte claude.ai (`claudeai`, relayé par Claude). Un serveur d'un autre transport
 * (`ws`, inconnu) n'est pas listé.
 */
export type ClaudeConnectorTransport = "stdio" | "http" | "sse" | "claudeai";

const CLAUDE_CONNECTOR_TRANSPORT_RECORD: Record<ClaudeConnectorTransport, true> = {
  stdio: true,
  http: true,
  sse: true,
  claudeai: true,
};
export const CLAUDE_CONNECTOR_TRANSPORTS = Object.keys(
  CLAUDE_CONNECTOR_TRANSPORT_RECORD,
) as readonly ClaudeConnectorTransport[];

/** Champs communs à tout connecteur listé. */
interface ClaudeConnectorBase {
  /**
   * Nom du serveur dans Claude Code, tel quel (`figma`, `claude.ai Figma`) : c'est lui que désignent
   * `connector.login` / `connector.remove`. Conforme à `isClaudeConnectorName` ; texte NON fiable
   * côté site, affiché en texte brut.
   */
  name: string;
  status: ClaudeConnectorStatus;
  /**
   * Autorisation automatique (#297, v28) : `true` si l'utilisateur a accepté, sur l'ordinateur, que
   * les agents appellent les outils de ce connecteur SANS demande (écriture comprise). Toujours
   * `false` pour la portée `managed`. Absent d'une liste envoyée à un site en v27.
   */
  autoAllowed?: boolean;
}

/**
 * Où joindre un connecteur `user` ou `managed`, sans secret :
 *  - `program` (`stdio`) : NOM du programme seul (dernier segment, sans chemin ni argument : ils
 *    peuvent porter un secret ou une donnée personnelle), au plus `MAX_CLAUDE_CONNECTOR_PROGRAM_LENGTH`,
 *    caractères de contrôle et de direction neutralisés ; absent s'il est illisible ;
 *  - `url` (`http`, `sse`) : adresse NETTOYÉE par les règles de `tools.ts` (identifiants `user:pass@`,
 *    fragment et paramètres nommés comme un secret retirés), au plus `MAX_TOOL_URL_LENGTH` ; absente si
 *    elle ne peut pas l'être.
 */
type ClaudeConnectorEndpoint =
  { transport: "stdio"; program?: string } | { transport: "http" | "sse"; url?: string };

/**
 * Connecteur Claude Code listé par le bridge (`connectors.listed`). `removable` vaut `true` pour la
 * seule portée `user` (D1, D5) ; un connecteur claude.ai a toujours le transport `claudeai`.
 */
export type ClaudeConnector =
  | (ClaudeConnectorBase & { scope: "user"; removable: true } & ClaudeConnectorEndpoint)
  | (ClaudeConnectorBase & { scope: "managed"; removable: false } & ClaudeConnectorEndpoint)
  | (ClaudeConnectorBase & { scope: "claudeai"; removable: false; transport: "claudeai" });

/**
 * Connecteur à ajouter à Claude Code (`connector.add`, D4), sans secret. Valeurs NON fiables côté
 * bridge, validées par les règles partagées de `tools.ts` (comme l'ancienne forme connecteur de
 * `SessionToolRef`) :
 *  - `name` : `TOOL_ID_PATTERN`, au plus `MAX_TOOL_ID_LENGTH` (nom du serveur dans Claude Code) ;
 *  - `command` (`stdio`) : programme nu et arguments, sans métacaractère, guillemet ni secret
 *    visible, au plus `MAX_TOOL_COMMAND_LENGTH` ;
 *  - `url` (`http`, `sse`) : `https:` (ou `http:` vers `LOCAL_TOOL_HOSTS`), sans identifiants,
 *    fragment ni paramètre nommé comme un secret, au plus `MAX_TOOL_URL_LENGTH`.
 * Les en-têtes (clé d'accès) ou variables d'environnement éventuels se saisissent SUR L'ORDINATEUR,
 * dans l'accord local, jamais sur le site.
 */
export type ClaudeConnectorDraft =
  | { name: string; transport: "stdio"; command: string }
  | { name: string; transport: "http" | "sse"; url: string };

/**
 * Raison d'échec de `connector.add` (`connector.add_failed`), jamais le texte de la CLI :
 *  - `invalid_connector` : brouillon refusé par les règles partagées ou locales du bridge ;
 *  - `declined` : l'utilisateur a refusé l'accord sur l'ordinateur ;
 *  - `no_local_approval` : aucun accord local affichable (ni terminal interactif, ni fenêtre de la
 *    coque) ;
 *  - `already_exists` : un serveur de ce nom existe déjà dans Claude Code ;
 *  - `binary_not_found` : binaire Claude introuvable ;
 *  - `timeout` : la CLI n'a pas répondu dans le délai (ou l'accord a expiré) ;
 *  - `failed` : autre échec de la CLI.
 */
export type ClaudeConnectorAddFailureReason =
  | "invalid_connector"
  | "declined"
  | "no_local_approval"
  | "already_exists"
  | "binary_not_found"
  | "timeout"
  | "failed";

const CLAUDE_CONNECTOR_ADD_FAILURE_REASON_RECORD: Record<ClaudeConnectorAddFailureReason, true> = {
  invalid_connector: true,
  declined: true,
  no_local_approval: true,
  already_exists: true,
  binary_not_found: true,
  timeout: true,
  failed: true,
};
export const CLAUDE_CONNECTOR_ADD_FAILURE_REASONS = Object.keys(
  CLAUDE_CONNECTOR_ADD_FAILURE_REASON_RECORD,
) as readonly ClaudeConnectorAddFailureReason[];

/**
 * Raison d'échec de `connector.login` (`connector.login_failed`) :
 *  - `unknown_connector` : nom absent de la dernière liste du bridge (ou liste indisponible) ; aucun
 *    processus lancé ;
 *  - `not_loginable` : connecteur connu mais dont l'état ne permet pas la connexion
 *    (`canLogInClaudeConnector`) ;
 *  - `binary_not_found` : binaire Claude introuvable ;
 *  - `no_terminal` : aucun terminal du système n'a pu être ouvert (R3 : `claude mcp login` s'exécute
 *    dans un vrai terminal) ;
 *  - `failed` : autre échec du lancement.
 */
export type ClaudeConnectorLoginFailureReason =
  "unknown_connector" | "not_loginable" | "binary_not_found" | "no_terminal" | "failed";

const CLAUDE_CONNECTOR_LOGIN_FAILURE_REASON_RECORD: Record<
  ClaudeConnectorLoginFailureReason,
  true
> = {
  unknown_connector: true,
  not_loginable: true,
  binary_not_found: true,
  no_terminal: true,
  failed: true,
};
export const CLAUDE_CONNECTOR_LOGIN_FAILURE_REASONS = Object.keys(
  CLAUDE_CONNECTOR_LOGIN_FAILURE_REASON_RECORD,
) as readonly ClaudeConnectorLoginFailureReason[];

/**
 * Raison d'échec de `connector.remove` (`connector.remove_failed`) :
 *  - `unknown_connector` : nom absent de la dernière liste du bridge ; aucun processus lancé ;
 *  - `not_removable` : connecteur `claudeai` (à retirer sur claude.ai) ou `managed` ;
 *  - `declined`, `no_local_approval`, `binary_not_found`, `timeout`, `failed` : comme pour l'ajout.
 * Un serveur déjà absent de Claude Code au moment du retrait (« not found » de la CLI) compte comme
 * retiré (`connector.removed`) : le but de l'utilisateur est atteint.
 */
export type ClaudeConnectorRemoveFailureReason =
  | "unknown_connector"
  | "not_removable"
  | "declined"
  | "no_local_approval"
  | "binary_not_found"
  | "timeout"
  | "failed";

const CLAUDE_CONNECTOR_REMOVE_FAILURE_REASON_RECORD: Record<
  ClaudeConnectorRemoveFailureReason,
  true
> = {
  unknown_connector: true,
  not_removable: true,
  declined: true,
  no_local_approval: true,
  binary_not_found: true,
  timeout: true,
  failed: true,
};
export const CLAUDE_CONNECTOR_REMOVE_FAILURE_REASONS = Object.keys(
  CLAUDE_CONNECTOR_REMOVE_FAILURE_REASON_RECORD,
) as readonly ClaudeConnectorRemoveFailureReason[];

/**
 * Raison d'échec de `connector.trust` (`connector.trust_failed`), jamais un texte :
 *  - `not_found` : nom absent de la dernière liste du bridge (ou liste indisponible), ou connecteur
 *    modifié pendant l'accord ;
 *  - `consent_refused` : l'accord sur l'ordinateur est refusé, a expiré ou ne peut pas s'afficher
 *    (aucun terminal interactif) ; rien n'est changé ;
 *  - `not_allowed` : portée `managed` (posée par l'administrateur), ou connecteur sans empreinte de
 *    configuration exploitable ;
 *  - `failed` : l'autorisation n'a pas pu être enregistrée sur l'ordinateur ; rien n'est changé.
 * La désactivation n'échoue que par `not_found` ou `failed`.
 */
export type ClaudeConnectorTrustFailureReason =
  "not_found" | "consent_refused" | "not_allowed" | "failed";

const CLAUDE_CONNECTOR_TRUST_FAILURE_REASON_RECORD: Record<
  ClaudeConnectorTrustFailureReason,
  true
> = {
  not_found: true,
  consent_refused: true,
  not_allowed: true,
  failed: true,
};
export const CLAUDE_CONNECTOR_TRUST_FAILURE_REASONS = Object.keys(
  CLAUDE_CONNECTOR_TRUST_FAILURE_REASON_RECORD,
) as readonly ClaudeConnectorTrustFailureReason[];

/** Nombre maximal de connecteurs dans `connectors.listed` ; au-delà : `truncated: true`. */
export const MAX_CLAUDE_CONNECTORS = 100;

/**
 * Longueur maximale du nom d'un connecteur Claude Code (et du segment serveur d'un nom d'outil
 * `mcp__<serveur>__<outil>`, `mcpServerOfTool`). Un serveur au nom plus long n'est pas listé.
 */
export const MAX_CLAUDE_CONNECTOR_NAME_LENGTH = 100;

/** Longueur maximale de `ClaudeConnector.program` (coupé au-delà). */
export const MAX_CLAUDE_CONNECTOR_PROGRAM_LENGTH = 100;

/** Forme de `connector.add.requestId` / `connector.remove.requestId` (sinon `error`). */
export const CLAUDE_CONNECTOR_REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * Caractères refusés dans un nom de connecteur : contrôle (C0, DEL, C1) et direction (marques et
 * enchâssements bidirectionnels), qui permettraient d'afficher un nom trompeur.
 */
const FORBIDDEN_NAME_CHARACTERS =
  // eslint-disable-next-line no-control-regex -- le motif cible précisément les caractères de contrôle
  /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/;

/**
 * Garde d'une valeur NON fiable (commande du site, événement du bridge, sortie du SDK) : est-ce un
 * nom de connecteur Claude Code acceptable ? Chaîne de 1 à `MAX_CLAUDE_CONNECTOR_NAME_LENGTH`
 * caractères, sans caractère de contrôle ni de direction, sans espace en tête ni en fin. Les espaces
 * et points internes sont permis (`claude.ai Figma`).
 */
export function isClaudeConnectorName(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= MAX_CLAUDE_CONNECTOR_NAME_LENGTH &&
    value.trim() === value &&
    !FORBIDDEN_NAME_CHARACTERS.test(value)
  );
}

/**
 * Règle « Se connecter » (D6), unique pour le site (bouton) et le bridge (acceptation de
 * `connector.login`) : authentification requise sur un connecteur distant ou claude.ai, ou échec
 * d'un connecteur HTTP / SSE (jeton expiré). Jamais pour une commande locale.
 */
export function canLogInClaudeConnector(
  connector: Pick<ClaudeConnector, "status" | "transport">,
): boolean {
  if (connector.transport === "stdio") return false;
  if (connector.status === "needs_auth") return true;
  return connector.status === "failed" && connector.transport !== "claudeai";
}
