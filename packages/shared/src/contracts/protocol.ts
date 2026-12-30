/**
 * Protocole d'échange entre l'app web (navigateur) et le bridge local, via WebSocket.
 * Chaque message est un objet JSON discriminé par son champ `type`.
 *
 * Séquence de connexion (le client parle en premier) :
 *  1. Le navigateur ouvre `ws://localhost:<port>`. Le bridge vérifie l'en-tête `Origin` lors de
 *     l'upgrade HTTP et répond `403` si elle n'est pas autorisée (aucun message WebSocket n'est
 *     alors échangé ; côté navigateur, la fermeture apparaît avec le code 1006).
 *  2. L'app envoie, dans les `HANDSHAKE_TIMEOUT_MS` qui suivent l'ouverture, soit `app.hello`
 *     (plage du protocole + token d'appairage), soit `app.pair` (plage du protocole + code
 *     d'appairage court, à usage unique, affiché dans le terminal du bridge). La plage de l'app est
 *     [`protocolVersion`, `maxProtocolVersion` (absent = `protocolVersion`)] (#155).
 *  3. Le bridge répond soit `bridge.hello` (succès, la session est authentifiée, à la plus haute
 *     version commune aux deux plages), soit `bridge.rejected` suivi de la fermeture avec le code
 *     `BRIDGE_CLOSE_CODES[reason]` (sauf session de maintenance, voir `bridge.rejected`).
 *     Ordre des refus : `invalid_message`, `protocol_mismatch`, puis `invalid_token` (`app.hello`)
 *     ou `too_many_attempts` puis `invalid_code` (`app.pair`).
 *  4. Une fois authentifié, le bridge émet `bridge.heartbeat` toutes les
 *     `HEARTBEAT_INTERVAL_MS` ; l'app considère la connexion morte au-delà de
 *     `HEARTBEAT_TIMEOUT_MS` sans message et se reconnecte.
 *  5. Juste après `bridge.hello`, le bridge envoie à cette seule connexion, dans cet ordre :
 *     a0. `bridge.paired` (seulement si la connexion s'est appairée par `app.pair`) : le token
 *        d'appairage, que l'app conserve et réutilise dans `app.hello` pour ses reconnexions (le
 *        code, à usage unique, n'est jamais renvoyé) ;
 *     a. `bridge.snapshot` : sessions en cours, fins de tâche récentes (rejouées), capacité ; l'app
 *        réconcilie ainsi ce qui s'est passé pendant une coupure (aucun événement n'est mis en
 *        file pour une connexion absente) ;
 *     a1. `claude.usage` (version négociée ≥ `CLAUDE_USAGE_PROTOCOL_VERSION`) : dernier état connu
 *        de l'utilisation de Claude (`unknown` si rien n'a encore été observé), pour que la jauge
 *        s'affiche sans attendre une tâche ;
 *     b. chaque `permission.request` encore en attente (même `requestId`, même `expiresAt`),
 *        précédée du `agent.status` `waiting_permission` de son agent : un onglet rechargé ou
 *        rouvert retrouve les demandes en cours ;
 *     c. (version négociée ≥ `AGENT_ACTIONS_PROTOCOL_VERSION`) chaque `agent.action` encore en
 *        attente (même `requestId`) : la connexion compte dès lors parmi celles qui peuvent répondre.
 *
 * Les événements sont diffusés à toutes les connexions authentifiées (plusieurs onglets), sauf les
 * réponses adressées à l'émetteur seul (indiquées sur chaque message) et `browser.frame`, envoyé aux
 * seules connexions qui regardent le navigateur de l'agent (`browser.watch`).
 *
 * Avant `bridge.hello`, le bridge n'émet rien d'autre que `bridge.rejected` : aucune information
 * (version du bridge, agents…) ne fuit vers un client non authentifié ; le refus
 * `protocol_mismatch` ne dit que la plage du protocole, le côté trop ancien et le mode de lancement.
 *
 * Compatibilité (#155, règles dans `docs/architecture.md`) : chaque côté n'émet un événement et
 * n'envoie une commande que si la version négociée les contient. Noyau de maintenance figé (aucun
 * champ retiré, aucun sens changé, seulement des ajouts facultatifs) : `app.hello`, `app.pair`,
 * `bridge.hello`, `bridge.rejected`, `bridge.heartbeat`, `bridge.update`, `bridge.update_status`.
 *
 * Le code court ne change rien aux protections de la connexion : vérification de l'`Origin` à
 * l'upgrade (403, avant tout message), écoute sur `127.0.0.1` seulement, délai de poignée de main,
 * taille des messages et nombre de connexions en attente s'appliquent à `app.pair` comme à
 * `app.hello`. Le bridge limite les essais de code (voir `docs/architecture.md`, #47).
 */
import type {
  Agent,
  AgentAction,
  AgentActionOutcome,
  AgentActivity,
  BrowserActionKind,
  BrowserActionOutcome,
  BrowserSensitiveReason,
  BrowserSessionState,
  CeoChatAuthor,
  CeoChatFailureReason,
  CeoDecision,
  BridgeUpdateState,
  ClaudeLoginFailureReason,
  ClaudeUsage,
  CeoFailureReason,
  CeoProposal,
  CeoProposalOutcome,
  ClaudeConnector,
  ClaudeConnectorAddFailureReason,
  ClaudeConnectorDraft,
  ClaudeConnectorLoginFailureReason,
  ClaudeConnectorRemoveFailureReason,
  ClaudeConnectorTrustFailureReason,
  ClaudeDesktopConnectorEntry,
  ClaudeDesktopImportFailureReason,
  ClaudeDesktopSourceState,
  DeliverableOrigin,
  DeliverableReadMode,
  DiscoveryRefusal,
  DiscoverySourceState,
  Id,
  LaunchMode,
  ModelAlias,
  OutdatedSide,
  PermissionOutcome,
  RejectionReason,
  StepKind,
  StepVerdict,
  Task,
  TaskFailureReason,
  TaskControlRejectionReason,
  TaskMessageRejectionReason,
  TaskRejectionReason,
  TaskStatus,
  TaskUsage,
  ToolDiscoverySource,
  ToolLinkStatus,
  AgentChatFailureReason,
  AgentChatProfile,
  AgentChatTask,
  AgentChatTurn,
} from "../domain";
import type { BROWSER_TOOL_ID } from "../domain";

/**
 * Constantes de connexion (shared kernel, `domain/connection.ts`), réexportées pour que le contrat
 * se lise d'un bloc. Un changement non rétrocompatible de ce fichier incrémente `PROTOCOL_VERSION`
 * dans `domain/connection.ts`, dans le même `/protocol-change`.
 */
export {
  HANDSHAKE_TIMEOUT_MS,
  HEARTBEAT_INTERVAL_MS,
  HEARTBEAT_TIMEOUT_MS,
  MAINTENANCE_SESSION_TIMEOUT_MS,
  BRIDGE_UPDATE_PROTOCOL_VERSION,
  CLAUDE_USAGE_PROTOCOL_VERSION,
  REACT_COMPONENT_PROTOCOL_VERSION,
  TOOL_DISCOVERY_PROTOCOL_VERSION,
  CEO_CHAT_PROTOCOL_VERSION,
  AGENT_CHAT_PROTOCOL_VERSION,
  REQUESTABLE_TOOLS_PROTOCOL_VERSION,
  SKILL_LEVELS_PROTOCOL_VERSION,
  AGENT_ACTIONS_PROTOCOL_VERSION,
  AGENT_WORKFLOW_ACTIONS_PROTOCOL_VERSION,
  CLAUDE_LOGIN_PROTOCOL_VERSION,
  CEO_ROUTINE_PROPOSAL_PROTOCOL_VERSION,
  CEO_RECRUITMENT_PROPOSAL_PROTOCOL_VERSION,
  CLAUDE_CONNECTORS_PROTOCOL_VERSION,
  CLAUDE_DESKTOP_IMPORT_PROTOCOL_VERSION,
  MIN_PROTOCOL_VERSION,
  PROTOCOL_VERSION,
} from "../domain/connection";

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
 * Longueur maximale (en `String.length`) de `agent.status.detail` et de `RunningTask.detail` :
 * phrase courte d'activité (« Lit src/index.ts »). Au-delà, le bridge coupe (sans drapeau
 * `truncated` : le détail est indicatif, jamais une base de décision).
 */
export const MAX_ACTIVITY_DETAIL_LENGTH = 200;

/**
 * Nombre maximal de fins de tâche (`task.completed` / `task.failed`) que le bridge conserve pour
 * les rejouer dans `bridge.snapshot.finished` : les plus récentes sont gardées, les plus anciennes
 * oubliées. Avec `MAX_EVENT_TEXT_LENGTH`, borne la taille d'un snapshot (≈ 330 000 caractères au
 * pire), envoyé une seule fois par connexion.
 */
export const MAX_REPLAYED_FINISHES = 20;

/**
 * Durée (ms, horloge du bridge) pendant laquelle une fin de tâche reste rejouable dans
 * `bridge.snapshot.finished`. Au-delà, ou après un redémarrage du bridge (journal en mémoire
 * seulement), la fin est perdue : l'app solde alors elle-même la tâche (session perdue).
 */
export const FINISH_RETENTION_MS = 60 * 60_000;

/**
 * Nombre maximal de projets dans `projects.listed`. Au-delà, le bridge garde les premiers (après
 * tri) et positionne `truncated: true`.
 */
export const MAX_LISTED_PROJECTS = 200;

/**
 * Longueur maximale (en `String.length`) d'un nom de projet listé. Un nom plus long est exclu de
 * `projects.listed` (et non coupé : il ne servirait plus de `workingDirectory`).
 */
export const MAX_PROJECT_NAME_LENGTH = 255;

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
 *    `"Bash"`). Ce sont des noms d'outils seulement (`TOOL_NAME_PATTERN`, pas de règles du type
 *    `Bash(*)`). Le bridge n'utilise jamais un mode de contournement des permissions.
 *  - `requestableTools` (#69, v18, facultatif, valeurs NON fiables) : outils que l'agent peut
 *    DEMANDER en plus de ses outils auto-approuvés. Liste FERMÉE : les outils PERMIS de la session
 *    sont `allowedTools` ∪ `requestableTools` (∪ `READ_ONLY_TOOLS` avec `auto_read_only`) ; tout
 *    autre outil intégré du SDK est interdit. Le web la dérive des capacités cochées
 *    (`CAPABILITY_TOOLS`). Au plus `MAX_REQUESTABLE_TOOLS` noms conformes à `TOOL_NAME_PATTERN`,
 *    d'au plus `MAX_AGENT_TOOL_NAME_LENGTH` caractères, sans doublon ; sinon `error` avec `taskId`,
 *    aucune session. Absente = comportement d'avant v18 (tout outil non auto-approuvé est demandé).
 *    `[]` = rien ne peut être demandé. Les outils MCP (`mcp__…`) ne sont pas concernés : ceux des
 *    connecteurs Claude Code et des plugins chargés suivent l'ordre ci-dessous, ceux du navigateur
 *    et les outils internes du bridge ont leurs règles.
 *    Le bridge ne présente au modèle que les outils intégrés permis (option `tools` du SDK) et
 *    refuse tout autre appel dans sa garde (défense en profondeur).
 *  - `skillLevels` (#209, v22, facultatif, valeurs NON fiables) : niveau par skill de l'espace de
 *    travail (`SkillLevels` : nom de skill → `SkillLevel`). Objet JSON (ni tableau, ni `null`) d'au
 *    plus `MAX_SKILL_LEVELS` entrées, clés conformes à `isSkillName` (`SKILL_NAME_PATTERN`, au plus
 *    `MAX_SKILL_NAME_LENGTH`), valeurs `never` | `ask` | `auto` (`isSkillLevel`) ; sinon `error` avec
 *    `taskId`, aucune session. Une clé qui ne désigne aucune skill découverte pour la tâche est
 *    ignorée. Lu par `skillLevelOf` (propriétés propres, défaut `ask`). Pour un appel de l'outil
 *    `Skill` dont l'entrée désigne une skill de l'espace de travail chargée dans la session
 *    (`skillNameOfToolInput`) : `never` refus définitif sans demande (`SKILL_NEVER_MESSAGE`), `ask`
 *    demande, `auto` exécuté ; indépendant de `toolApproval` et de `allowedTools`. Tout autre appel
 *    de `Skill` (skill d'un plugin relié, nom invalide) reste demandé.
 *  - `toolApproval` : sort des outils permis (voir `ToolApprovalPolicy`). Ordre de décision du
 *    bridge pour chaque appel d'outil (y compris ceux des sous-agents) :
 *      1. outil fichier (Read, Write, Edit, MultiEdit, NotebookEdit, Glob, Grep, LS) visant un
 *         chemin hors du dossier de travail de la tâche : refus définitif, jamais soumis ;
 *      2. outil intégré interdit (`requestableTools` présent et outil hors des outils permis) :
 *         refus définitif, jamais soumis, `FORBIDDEN_TOOL_MESSAGE` renvoyé à l'agent ; outil MCP
 *         d'un serveur dont la `source` n'est pas admise (`project`, `local`, `dynamic`, `agent`,
 *         inconnue ; #290, D2) : refus définitif, avec un message à l'agent ;
 *      3. outil de fonctionnement (`SILENT_OPERATING_TOOLS`, #207) : exécuté, sans demande ;
 *         appel de `Skill` d'une skill de l'espace de travail (#209) : selon son niveau
 *         (`skillLevelOf`, voir `skillLevels`) ; autre appel de `Skill` : demandé ;
 *      4. outil dans `allowedTools`, ou dans `READ_ONLY_TOOLS` avec `auto_read_only`, ou outil de
 *         connecteur Claude Code annoté lecture seule (`readOnlyHint`, état lu par
 *         `mcpServerStatus`) avec `auto_read_only`, ou serveur ouvert pour la session par
 *         « Toujours autoriser » : exécuté ;
 *      5. sinon : `permission.request`, l'outil n'est exécuté que sur `permission.response` avec
 *         `allow: true`.
 *    L'ancienne étape « niveau par connecteur » (`connectorLevels`, #207) a disparu avec #290.
 *    Un outil Bash approuvé dispose des droits complets de l'utilisateur (sandbox : issue #33).
 *  - `model` : identifiant de modèle du SDK (`[A-Za-z0-9._:[\]-]`, commence par un alphanumérique) ; chaîne vide = modèle par défaut du compte.
 */
export type AgentSessionConfig = Pick<
  Agent,
  | "id"
  | "name"
  | "systemPrompt"
  | "allowedTools"
  | "requestableTools"
  | "skillLevels"
  | "toolApproval"
  | "model"
>;

/**
 * Référence d'un outil transmise au bridge (#117) : la forme publiée d'un outil du catalogue de
 * l'entreprise (`ToolRef` du web, #116), discriminée par `kind` : plugin ou navigateur. Depuis #290
 * (v27), plus de forme connecteur : les connecteurs viennent de Claude Code (`connectors.list`) et un
 * ajout passe par `connector.add` (`ClaudeConnectorDraft`). Liste FERMÉE de champs, sans aucun
 * secret. Le bridge associe chaque référence à ce qu'il détient localement (autorisation) par son
 * EMPREINTE (sorte, chemin réel du plugin) : une référence modifiée n'hérite jamais de
 * l'autorisation de l'ancienne (`changed`).
 *
 * Valeurs NON fiables côté bridge : il les revalide avec les règles partagées
 * (`shared/domain/tools.ts`), puis ses règles locales ; une référence refusée vaut `invalid` et n'est
 * jamais chargée.
 *  - `id` : `TOOL_ID_PATTERN`, au plus `MAX_TOOL_ID_LENGTH` ; `BROWSER_TOOL_ID` réservé au navigateur.
 *  - `name` : nom affiché, 1 à `MAX_TOOL_NAME_LENGTH` caractères, sans caractère de contrôle ; texte
 *    non fiable, neutralisé par le bridge avant tout affichage dans le terminal.
 *  - `path` (plugin) : relatif au dossier des plugins du bridge, sans segment `..`, au plus
 *    `MAX_TOOL_PATH_LENGTH` ; le bridge exige que son chemin réel (liens suivis) reste dedans.
 */
export type SessionToolRef =
  | { kind: "plugin"; id: string; name: string; path: string }
  | { kind: "browser"; id: typeof BROWSER_TOOL_ID; name: string };

/**
 * État de liaison d'un outil sur cet ordinateur (voir `ToolLinkStatus`). `message` : phrase du
 * bridge, au plus `MAX_TOOL_LINK_MESSAGE_LENGTH` caractères, jamais un secret ni la sortie brute
 * d'un serveur ; à afficher en texte brut.
 */
export interface ToolLinkReport {
  toolId: string;
  status: ToolLinkStatus;
  message?: string;
}

/**
 * Référence d'outil proposée à l'import (#148) : un `SessionToolRef` de plugin (depuis #290, les
 * connecteurs viennent de Claude Code et ne s'importent plus), conforme aux règles partagées
 * (`shared/domain/tools.ts`). `id` est l'identifiant SUGGÉRÉ (slug du nom), que le site peut
 * changer ; `path` est relatif au dossier des plugins du bridge, jamais un chemin absolu.
 */
export type DiscoveredToolRef = Extract<SessionToolRef, { kind: "plugin" }>;

/** Origine d'une entrée découverte (aujourd'hui toujours `claude_code_plugins`). */
export interface DiscoveredToolOrigin {
  source: ToolDiscoverySource;
}

/** État d'une source dans `tools.discovered` : exactement un par source de `TOOL_DISCOVERY_SOURCES`. */
export interface DiscoverySourceReport {
  source: ToolDiscoverySource;
  state: DiscoverySourceState;
}

/** Champs communs à toute entrée découverte. */
interface DiscoveredToolBase {
  /** Opaque (`DISCOVERY_ENTRY_ID_PATTERN`), unique dans la réponse. */
  entryId: string;
  /**
   * Sources où la même référence a été trouvée (au moins une, sans doublon, au plus
   * `MAX_DISCOVERED_TOOL_ORIGINS` : au-delà, le bridge coupe et positionne `truncated: true`). Le
   * doublon face aux outils déjà présents dans l'entreprise est calculé par le site (même chemin).
   */
  origins: DiscoveredToolOrigin[];
  /**
   * `nom@marketplace` du registre des plugins installés (au plus `MAX_TOOL_NAME_LENGTH`) et sa
   * version (au plus `MAX_PLUGIN_VERSION_LENGTH`). Jamais `installPath` (chemin absolu de
   * l'ordinateur). Absents si l'entrée est mal formée.
   */
  plugin?: string;
  pluginVersion?: string;
}

/**
 * Entrée de `tools.discovered`, discriminée par `importable` :
 *  - `true` : `tool` est la référence de plugin à proposer, ajoutée par le site via l'ajout existant
 *    (validation du domaine Organisation, `MAX_COMPANY_TOOLS`) ;
 *  - `false` : motif `refusal`, et seulement `kind` et `name` (au plus `MAX_TOOL_NAME_LENGTH`, coupé,
 *    caractères de contrôle neutralisés) : pas de chemin. Le site l'affiche désactivée, non cochable.
 */
export type DiscoveredTool =
  | (DiscoveredToolBase & { importable: true; tool: DiscoveredToolRef })
  | (DiscoveredToolBase & {
      importable: false;
      refusal: DiscoveryRefusal;
      kind: "plugin";
      name: string;
    });

/**
 * Politique du navigateur pour une session (#120), transmise avec `task.assign` ; ignorée si
 * l'outil `browser` n'est pas dans `task.assign.tools`. Valeurs NON fiables côté bridge.
 *  - `allowedDomains` : liste facultative, par agent, des domaines où l'agent navigue sans
 *    demander (`BROWSER_DOMAIN_PATTERN`, au plus `MAX_BROWSER_DOMAIN_LENGTH` caractères chacun, au
 *    plus `MAX_BROWSER_ALLOWED_DOMAINS`, sans doublon). Une entrée couvre ses sous-domaines.
 *    Absente : aucune restriction de domaine (les autres règles restent). Vide : toute navigation
 *    vers un domaine demande l'accord. Une navigation hors liste est une action sensible
 *    (`domain_not_allowed`), soumise à l'utilisateur.
 * Liste mal formée : `error` avec `taskId`, aucune session.
 */
export interface BrowserPolicy {
  allowedDomains?: string[];
}

/**
 * Modèles accessibles au compte Claude de l'ordinateur (#125), dans `models.checked`. Sert
 * uniquement à l'affichage (griser un choix) : jamais une raison de refuser un alias.
 *  - `known` : alias (`MODEL_ALIASES`) accessibles, sans doublon ; un alias absent est inaccessible.
 *  - `unknown` : le bridge n'a pas pu savoir (échec, délai dépassé, CLI trop ancienne, aucune ligne
 *    reconnue) ; repli : tout est proposé, rien n'est grisé.
 * Valeurs NON fiables côté web : un élément hors `MODEL_ALIASES` rend l'ensemble `unknown`.
 * Aucun identifiant de version ni nom d'affichage n'est transmis.
 */
export type ModelAvailability =
  { status: "known"; available: ModelAlias[] } | { status: "unknown" };

/**
 * Connexion de Claude sur l'ordinateur relié (#163), dans `claude.checked`. Sert uniquement à
 * l'affichage.
 *  - `signed_in` : des identifiants sont présents (abonnement, clé d'API ou fournisseur externe) ;
 *    leur validité n'est pas vérifiée.
 *  - `signed_out` : aucun identifiant ; les tâches échoueront tant que l'utilisateur ne se connecte pas.
 *  - `unknown` : le bridge n'a pas pu savoir ; repli : rien n'est affiché.
 * Valeur NON fiable côté web : une valeur hors union est lue comme `unknown`.
 */
export type ClaudeSignInStatus = "signed_in" | "signed_out" | "unknown";

/**
 * Longueur maximale (en `String.length`) de `browser.frame.data` : image JPEG encodée en base64,
 * sans préfixe `data:`. Le bridge n'émet jamais une image plus grosse (il la saute).
 */
export const MAX_BROWSER_FRAME_DATA_LENGTH = 262_144;

/** Dimensions maximales (pixels) d'une image `browser.frame` (fenêtre d'affichage du navigateur). */
export const MAX_BROWSER_FRAME_WIDTH = 1280;
export const MAX_BROWSER_FRAME_HEIGHT = 800;

/**
 * Cadence maximale des `browser.frame` d'un agent vers une connexion. Le bridge saute des images
 * plutôt que d'accumuler du retard (connexion lente : images sautées, jamais mises en file).
 */
export const MAX_BROWSER_FRAMES_PER_SECOND = 8;

/**
 * Longueur maximale d'une URL affichée (`browser.frame.url`, `browser.action.url`,
 * `browser.state.url`). Ces URL sont « affichables » : le bridge en retire les identifiants
 * (`user:pass@`) et le fragment, et remplace la valeur des paramètres nommés comme un secret
 * (`SECRET_PARAMETER_NAME`) par `•••` ; au-delà de la borne, il coupe.
 */
export const MAX_BROWSER_URL_LENGTH = 2_048;

/** Longueur maximale de `BrowserActionEntry.target` (coupée par le bridge). */
export const MAX_BROWSER_ACTION_TARGET_LENGTH = 120;

/** Longueur maximale de `BrowserActionEntry.message` et de `browser.state.message`. */
export const MAX_BROWSER_ACTION_MESSAGE_LENGTH = 200;

/**
 * Nombre maximal d'entrées du journal de la session en cours rejouées à une connexion qui commence à
 * regarder (`browser.watch`) : les plus récentes.
 */
export const MAX_REPLAYED_BROWSER_ACTIONS = 50;

/** Nombre maximal d'agents qu'une même connexion regarde à la fois (au-delà : `error`). */
export const MAX_BROWSER_WATCHES_PER_CONNECTION = 4;

/**
 * Entrée du journal des actions du navigateur d'un agent (`browser.action`). Une action sensible
 * produit d'abord une entrée `awaiting_permission` (avec `requestId`, la `permission.request`
 * correspondante), puis une entrée finale de même `actionId` qui la remplace.
 *  - `actionId` : identifiant généré par le bridge, unique dans la session de l'agent.
 *  - `target` : cible lisible (rôle et nom accessible de l'élément, ex. « bouton « Passer la
 *    commande » »), au plus `MAX_BROWSER_ACTION_TARGET_LENGTH`. Texte venant de la page : non fiable,
 *    caractères de contrôle et de direction remplacés par `[U+XXXX]`, à afficher en texte brut.
 *    Ne contient JAMAIS la valeur saisie.
 *  - `url` : URL affichable de la page (destination pour `navigate`), au plus `MAX_BROWSER_URL_LENGTH`.
 *  - `sensitive` : raison, si l'action est sensible (demandée ou refusée).
 *  - `typedLength` : pour `type`, longueur de la saisie ; la valeur n'est jamais dans le journal
 *    (elle peut être un secret, et la vue en direct peut être regardée par d'autres).
 *  - `requestId` : la `permission.request` de cette action, s'il y en a eu une.
 *  - `message` : phrase du bridge (raison d'un échec ou d'un refus), au plus
 *    `MAX_BROWSER_ACTION_MESSAGE_LENGTH`, jamais le contenu brut de la page.
 *  - `timestamp` : ms depuis l'epoch, horloge du bridge.
 */
export interface BrowserActionEntry {
  actionId: Id;
  kind: BrowserActionKind;
  target?: string;
  url: string;
  outcome: BrowserActionOutcome;
  sensitive?: BrowserSensitiveReason;
  typedLength?: number;
  requestId?: Id;
  message?: string;
  timestamp: number;
}

/**
 * Codes de fermeture WebSocket (plage applicative 4000–4999) utilisés après `bridge.rejected`.
 * L'app ne doit PAS se reconnecter automatiquement sur `invalid_token`, `protocol_mismatch` (sauf
 * après une mise à jour de l'assistant, `bridge.update_status` `installing`),
 * `invalid_code` ni `too_many_attempts` (l'utilisateur doit agir : le code est à usage unique) ; les autres fermetures déclenchent la reconnexion automatique.
 */
export const BRIDGE_CLOSE_CODES = {
  invalid_token: 4001,
  protocol_mismatch: 4002,
  handshake_timeout: 4003,
  invalid_message: 4004,
  invalid_code: 4005,
  too_many_attempts: 4006,
} as const satisfies Record<RejectionReason, number>;

/**
 * Fin réussie d'une tentative : `result` est la réponse finale de l'agent (coupée à
 * `MAX_EVENT_TEXT_LENGTH`, `truncated`). Émise en direct ou rejouée dans `bridge.snapshot.finished`.
 *
 * `verdict` (#72) : présent si et seulement si le `task.assign` de cette tentative portait
 * `stepKind: "check"`. C'est le dernier verdict valide rendu par l'agent via l'outil de verdict ;
 * sans verdict valide, `{ outcome: "ko", comment: MISSING_VERDICT_COMMENT, missing: true }`. Jamais
 * coupé (`truncated` ne concerne que `result`). Une étape de contrôle qui échoue (`task.failed`) n'a
 * pas de verdict : c'est un échec d'exécution, pas un KO. L'app traite la fin d'une étape de
 * contrôle reçue sans `verdict` comme `missing` (jamais comme un OK).
 */
export interface TaskCompletedEvent {
  type: "task.completed";
  taskId: Id;
  agentId: Id;
  /** `attemptId` du `task.assign` qui a démarré cette exécution, renvoyé tel quel. */
  attemptId: Id;
  result: string;
  truncated: boolean;
  usage: TaskUsage;
  verdict?: StepVerdict;
  /**
   * Livrables de la tentative (#124), au plus `MAX_DELIVERABLES_PER_TASK`, chemins uniques : les
   * `declared` d'abord, puis les `created` dans l'ordre de création. Absent ou vide : aucun.
   * Relayés au serveur avec la fin de tâche (même transaction, même idempotence par `attemptId`)
   * et rejoués dans `bridge.snapshot.finished`. Valeurs NON fiables côté serveur : revalidées.
   */
  deliverables?: DeliverableReport[];
  /** Vrai si des livrables ont été omis (borne `MAX_DELIVERABLES_PER_TASK` atteinte). */
  deliverablesTruncated?: boolean;
}

/**
 * Métadonnées d'un livrable (#124), jamais son contenu. Le type (`DeliverableKind`) et le type MIME
 * ne sont pas transmis : chaque côté les déduit de l'extension de `path`
 * (`DELIVERABLE_TYPES_BY_EXTENSION`).
 *
 * Retenu par le bridge : fichier CRÉÉ par `Write` pendant la tâche (absent au `tool_use`, résultat
 * sans erreur) ou DÉCLARÉ par l'agent (`declare_deliverable`, validé immédiatement). Un même chemin
 * n'apparaît qu'une fois (`declared` l'emporte, la dernière déclaration fixe le titre). Mesuré à la
 * fin de la tâche : fichier disparu, hors du dossier de travail ou sensible (`SENSITIVE_*`) : omis.
 */
export interface DeliverableReport {
  /**
   * Chemin relatif au dossier de travail de la session, séparateur `/`, forme NFC, sans `.`, `..`,
   * segment vide ni `\`, au plus `MAX_DELIVERABLE_PATH_LENGTH` caractères.
   */
  path: string;
  /**
   * Titre déclaré, sinon nom du fichier ; non vide, au plus `MAX_DELIVERABLE_TITLE_LENGTH`
   * caractères, caractères de contrôle et de direction remplacés par `[U+XXXX]`. Texte issu du
   * modèle : à afficher en texte brut.
   */
  title: string;
  /** Taille en octets, mesurée à la fin de la tâche. */
  bytes: number;
  origin: DeliverableOrigin;
}

/**
 * Raison d'un échec de `deliverable.read` / `deliverable.reveal` (`deliverable.failed`). Les
 * messages ne contiennent jamais de chemin (pas de fuite d'information sur le système de fichiers).
 */
export type DeliverableAccessFailure =
  /** Forme invalide : chemin absolu, `\0`, `\`, `..`, segment vide, trop long. */
  | "invalid_request"
  /** Projet ou fichier inexistant. */
  | "not_found"
  /** Projet hors de la racine des espaces de travail, ou chemin réel hors du projet. */
  | "outside_project"
  /** Chemin demandé ou chemin réel sensible (`SENSITIVE_PATH_SEGMENTS`, `SENSITIVE_FILE_PATTERNS`). */
  | "sensitive"
  /** Pas un fichier régulier (dossier, périphérique…). */
  | "not_a_file"
  /**
   * Plus de `MAX_DELIVERABLE_READ_BYTES` octets (`bytes` renseigné) : aperçu impossible. En lecture
   * `compiled` (#153) : source au-delà de `MAX_REACT_COMPONENT_SOURCE_BYTES` ou bundle au-delà de
   * `MAX_COMPILED_COMPONENT_BYTES` (`bytes` : taille dépassée, source ou bundle).
   */
  | "too_large"
  /** Lecture refusée par le système ou fichier modifié pendant la vérification. */
  | "unreadable"
  /** Lecture remplacée par une `deliverable.read` plus récente de la même connexion. */
  | "superseded"
  /** Aucun explorateur de fichiers disponible (ordinateur sans environnement graphique). */
  | "reveal_unavailable"
  /**
   * Lecture `compiled` (#153) : importation hors `REACT_COMPONENT_MODULES` (`module` renseigné),
   * relative comprise. Le site garde l'onglet Code en repli.
   */
  | "unsupported_import"
  /**
   * Lecture `compiled` (#153) : erreur de syntaxe, pas d'export par défaut, bundle contenant
   * `</script` ou `<!--`, ou délai de compilation dépassé (`message` renseigné).
   */
  | "compile_error";

/**
 * Forme exigée par le bridge pour `deliverable.read.requestId` / `deliverable.reveal.requestId`
 * (identifiant généré par l'app) ; sinon `error`.
 */
export const DELIVERABLE_REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * Fin en échec d'une tentative. `usage` est absent si le SDK n'a pas pu le fournir (ex. interruption
 * précoce). `message` est coupé à `MAX_EVENT_TEXT_LENGTH`. Émise en direct ou rejouée dans
 * `bridge.snapshot.finished`.
 *
 * `reason: "usage_limit"` (#15, version négociée ≥ `CLAUDE_USAGE_PROTOCOL_VERSION`, sinon
 * `execution_error`) : la session s'est arrêtée parce que la limite d'utilisation de Claude est
 * atteinte (message assistant `error: "rate_limit"` du SDK, ou `rate_limit_info.status` `rejected`).
 * Précédée d'un `claude.usage` portant la fenêtre `limit_reached`. Le site ne compte pas la tâche
 * comme échouée : il la remet en attente et la confie de nouveau après la remise à zéro.
 *
 * `reason: "not_signed_in"` (#216, version négociée ≥ `CLAUDE_LOGIN_PROTOCOL_VERSION`, sinon
 * `execution_error` avec le même `message`, y compris dans le rejeu de `bridge.snapshot`) : Claude
 * a refusé la session faute d'identifiants valides sur l'ordinateur. `message` est un texte du
 * bridge, jamais l'erreur brute de la CLI. La tâche est échouée ; le site propose « Se connecter à
 * Claude » (`claude.login`).
 */
export interface TaskFailedEvent {
  type: "task.failed";
  taskId: Id;
  agentId: Id;
  /** `attemptId` du `task.assign` qui a démarré cette exécution, renvoyé tel quel. */
  attemptId: Id;
  reason: TaskFailureReason;
  message: string;
  usage?: TaskUsage;
}

/**
 * L'agent a une question pour l'utilisateur (#326, version négociée ≥
 * `AGENT_QUESTIONS_PROTOCOL_VERSION`) : il a appelé `ask_user`, ce qui termine la tentative. Ni un
 * succès ni un échec : la tâche attend une réponse, puis repart dans une nouvelle tentative
 * (`task.assign` dont `prompt` porte la question et la réponse). Émise en direct ou rejouée dans
 * `bridge.snapshot.finished`. Aucune consommation : la session est arrêtée avant le résultat du SDK.
 *
 * `question` : non vide, au plus `MAX_AGENT_QUESTION_LENGTH` caractères, jamais coupée (le bridge
 * refuse l'appel au-delà), caractères de contrôle et de direction neutralisés sauf `\n`. Texte issu du
 * modèle : à afficher en texte brut. Valeur NON fiable côté serveur : revalidée.
 */
export interface TaskQuestionEvent {
  type: "task.question";
  taskId: Id;
  agentId: Id;
  /** `attemptId` du `task.assign` qui a démarré cette exécution, renvoyé tel quel. */
  attemptId: Id;
  question: string;
}

/**
 * Suite donnée à un `task.message` (#420, version négociée ≥ `TASK_MESSAGE_PROTOCOL_VERSION`) :
 *  - `sent` : ajouté à la session de l'agent ; diffusé à toutes les connexions avec son texte, pour
 *    que chaque onglet le montre dans le journal ;
 *  - `read` : l'agent l'a lu (entre deux actions) ; diffusé. Absent si la tâche se termine avant, ou
 *    si le moteur ne sait pas suivre la lecture ;
 *  - `rejected` : pas transmis, avec son motif ; à l'émetteur seul.
 * Un renvoi du même `messageId` n'est jamais transmis deux fois : l'émetteur reçoit son état courant.
 * `text` : texte de l'utilisateur, à afficher en texte brut.
 */
export type TaskMessageStatusEvent = {
  type: "task.message_status";
  taskId: Id;
  attemptId: Id;
  messageId: Id;
} & (
  | { status: "sent"; agentId: Id; text: string }
  | { status: "read"; agentId: Id }
  | { status: "rejected"; reason: TaskMessageRejectionReason }
);

/**
 * Session en cours au moment d'un `bridge.snapshot` : tâche démarrée (`task.started` émis) et pas
 * encore terminée. `activity` / `detail` reprennent le dernier `agent.status` de la session
 * (`detail` coupé à `MAX_ACTIVITY_DETAIL_LENGTH`, texte issu du modèle : à afficher en texte brut).
 */
export interface RunningTask {
  taskId: Id;
  agentId: Id;
  attemptId: Id;
  activity: AgentActivity;
  detail?: string;
}

/**
 * Tâche en pause (#422, `bridge.snapshot.paused`) : aucune session ne tourne et aucune place n'est
 * prise, mais l'agent reste pris par elle. Gardée en mémoire : un redémarrage du bridge la perd.
 */
export interface PausedTask {
  taskId: Id;
  agentId: Id;
  attemptId: Id;
}

/**
 * Projet de l'ordinateur : sous-dossier direct de la racine des espaces de travail
 * (`OPEN_SPACE_WORKSPACE_ROOT`), désigné par son nom seul (jamais un chemin).
 */
export interface ListedProject {
  /** Nom du dossier, utilisable tel quel comme `task.assign.workingDirectory`. */
  name: string;
}

/**
 * Tâche soumise au CEO (`ceo.decide.task`). `title` au plus `MAX_CEO_BRIEF_TITLE_LENGTH`
 * caractères, non vide ; `description` au plus `MAX_CEO_BRIEF_DESCRIPTION_LENGTH` (vide permise).
 */
export type CeoTaskBrief = Pick<Task, "id" | "title" | "description">;

/**
 * Agent de l'entreprise parmi lesquels le CEO choisit (`ceo.decide.team`). Le bridge est sans état
 * et n'a pas accès au serveur : il ne connaît l'équipe que par ce que l'app lui envoie. L'app n'y
 * met que les agents qui peuvent recevoir une tâche : ni le CEO lui-même, ni un agent sans bureau.
 * Textes (`name`, `role`, `officeName`, `project`) : au plus `MAX_CEO_BRIEF_FIELD_LENGTH`
 * caractères ; `name` et `role` non vides.
 */
export interface CeoTeamMember {
  agentId: Id;
  name: string;
  role: string;
  officeId: Id;
  officeName: string;
  /** Projet du bureau (`Office.workingDirectory`) ; chaîne vide : aucun projet. */
  project: string;
  /** `true` si l'agent a déjà une tâche en cours ou réservée. */
  busy: boolean;
}

/** Nombre maximal d'agents dans `ceo.decide.team` (au-delà : `invalid_request`). */
export const MAX_CEO_TEAM_SIZE = 100;

/** Longueur maximale de `CeoTaskBrief.title` (borne du titre d'une tâche côté web). */
export const MAX_CEO_BRIEF_TITLE_LENGTH = 200;

/** Longueur maximale de `CeoTaskBrief.description` (borne de la description côté web). */
export const MAX_CEO_BRIEF_DESCRIPTION_LENGTH = 20_000;

/** Longueur maximale de chaque texte d'un `CeoTeamMember`. */
export const MAX_CEO_BRIEF_FIELD_LENGTH = 255;

/**
 * Message de l'historique de la discussion avec le CEO (#126), dans `ceo.message.history` (du plus
 * ancien au plus récent ; le nouveau message de l'utilisateur n'y figure pas).
 *  - `text` : au plus `MAX_CEO_CHAT_TURN_LENGTH` caractères ; vide permis seulement si `proposal`
 *    est présente (message du CEO réduit à une proposition) ;
 *  - `proposal` : rappel d'une proposition du CEO et de sa suite, seulement si `author` est `ceo`.
 */
export interface CeoChatTurn {
  author: CeoChatAuthor;
  text: string;
  proposal?: CeoChatProposalTrace;
}

/**
 * Rappel d'une proposition passée (`CeoChatTurn.proposal`) : titre (au plus
 * `MAX_CEO_PROPOSAL_TITLE_LENGTH`), agent proposé et suite donnée. Rien n'est revalidé contre
 * l'équipe : c'est de l'histoire, pas une demande. `kind` (#223) : `"routine"` pour une
 * proposition de routine, absent pour une tâche ; envoyé seulement si la version négociée atteint
 * `CEO_ROUTINE_PROPOSAL_PROTOCOL_VERSION` (un bridge plus ancien refuserait la clé inconnue).
 */
export interface CeoChatProposalTrace {
  title: string;
  agentId: Id;
  outcome: CeoProposalOutcome;
  kind?: "routine";
}

/**
 * Bureau de l'entreprise (`ceo.message.context.offices`). `name` et `project` : au plus
 * `MAX_CEO_BRIEF_FIELD_LENGTH` ; `name` non vide ; `project` vide : aucun projet.
 */
export interface CeoChatOffice {
  officeId: Id;
  name: string;
  project: string;
  /** v31 : places et agents présents, entiers ≥ 0, envoyés ensemble ou pas du tout. */
  seats?: number;
  headcount?: number;
}

/**
 * Tâche de l'entreprise (`ceo.message.context.tasks`), lue par l'outil interne `list_tasks`.
 * `title` : 1 à `MAX_CEO_BRIEF_TITLE_LENGTH` ; `agentId` nul : tâche non confiée (`backlog`) ;
 * `failed` : la dernière tentative a échoué. Jamais la description ni le résultat (taille, et
 * contenu produit par des agents).
 */
export interface CeoChatTask {
  taskId: Id;
  title: string;
  status: TaskStatus;
  officeId: Id;
  agentId: Id | null;
  failed: boolean;
}

/**
 * Routine de l'entreprise (`ceo.message.context.routines`), lue par l'outil interne
 * `list_routines`. `title` : 1 à `MAX_CEO_BRIEF_TITLE_LENGTH` ; `assigneeName` (agent, « CEO » ou
 * workflow) et `scheduleLabel` (planning lisible, composé par le navigateur) : au plus
 * `MAX_CEO_BRIEF_FIELD_LENGTH` ; `nextRunAt` : prochaine exécution (ms depuis l'epoch), nul si
 * aucune (en pause, terminée). Jamais la consigne de la routine.
 */
export interface CeoChatRoutine {
  routineId: Id;
  title: string;
  active: boolean;
  officeId: Id;
  assigneeName: string;
  scheduleLabel: string;
  nextRunAt: number | null;
}

/** Profil que le CEO peut proposer de recruter (#301) ; `role` au plus `MAX_CEO_BRIEF_FIELD_LENGTH`. */
export interface CeoRecruitableProfile {
  profileId: string;
  role: string;
}

/**
 * Données de l'entreprise transmises au CEO (`ceo.message.context`) : le bridge est sans état et n'a
 * pas accès au serveur. Le navigateur les compose à partir de l'API du serveur, limitée à
 * l'entreprise de l'utilisateur (#123) ; les outils internes du CEO (`list_team`, `list_tasks`,
 * `list_routines`) ne lisent QUE ces données.
 *  - `now` : horloge du navigateur (ms depuis l'epoch) ; `timeZone` : `CEO_CHAT_TIME_ZONE_PATTERN` ;
 *  - `offices` : au plus `MAX_CEO_CHAT_OFFICES`, `officeId` uniques ;
 *  - `team` : agents qui peuvent recevoir une tâche (comme `ceo.decide.team` : ni le CEO, ni un agent
 *    sans bureau), au plus `MAX_CEO_TEAM_SIZE`, `agentId` uniques, chaque `officeId` présent dans
 *    `offices` ;
 *  - `tasks` : au plus `MAX_CEO_CHAT_TASKS`, `taskId` uniques, les tâches non terminées d'abord puis
 *    les plus récemment modifiées ; `tasksTruncated` : des tâches ont été omises ;
 *  - `routines` : au plus `MAX_CEO_CHAT_ROUTINES`, `routineId` uniques ; `routinesTruncated` idem.
 */
export interface CeoChatContext {
  /**
   * v31 : profils du catalogue intégré pas encore embauchés, au plus
   * `MAX_CEO_CHAT_RECRUITABLE_PROFILES`, `profileId` uniques.
   */
  recruitableProfiles?: CeoRecruitableProfile[];
  now: number;
  timeZone: string;
  offices: CeoChatOffice[];
  team: CeoTeamMember[];
  tasks: CeoChatTask[];
  tasksTruncated: boolean;
  routines: CeoChatRoutine[];
  routinesTruncated: boolean;
}

/**
 * Bornes de la discussion avec le CEO (shared kernel, `domain/ceo.ts`, décision 10 de #126),
 * réexportées pour que le contrat se lise d'un bloc.
 */
export { MAX_CEO_CHAT_COMMAND_BYTES, MAX_CEO_DELTA_LENGTH } from "../domain/ceo";

/**
 * Bureau de l'entreprise dans le contexte d'organisation (#212). `name` : 1 à
 * `MAX_ORGANISATION_FIELD_LENGTH` caractères ; `officeId` non vide.
 */
export interface OrganisationOffice {
  officeId: Id;
  name: string;
}

/**
 * Agent de l'équipe dans le contexte d'organisation (#212) : agent embauché rangé dans un bureau,
 * jamais le CEO ; l'agent de la session peut y figurer (il peut se confier une tâche, qui partira
 * après la tâche en cours). `name` : 1 à `MAX_ORGANISATION_FIELD_LENGTH` caractères ; `role` : au
 * plus `MAX_ORGANISATION_FIELD_LENGTH` (vide permis) ; `officeId` présent dans `offices`.
 */
export interface OrganisationTeamMember {
  agentId: Id;
  name: string;
  role: string;
  officeId: Id;
}

/**
 * Workflow de l'entreprise dans le catalogue du contexte d'organisation (#213, v24) : jamais un
 * workflow par défaut. DONNÉES pour le modèle, jamais des instructions.
 *  - `name` : 1 à `MAX_ORGANISATION_FIELD_LENGTH` caractères ; `description` : au plus
 *    `MAX_WORKFLOW_DESCRIPTION_LENGTH` (vide permis) ; `workflowId` non vide ;
 *  - `stepCount` : entier de 1 à `MAX_WORKFLOW_STEPS` ;
 *  - `agentIds` : agents des étapes encore présents dans `team`, distincts, dans l'ordre des étapes,
 *    au plus `stepCount` ;
 *  - `needsRepair` : une étape a un agent renvoyé ou à choisir (`stepsToRepair` du web) :
 *    `start_workflow` sera refusé (`workflow_not_launchable`).
 */
export interface OrganisationWorkflow {
  workflowId: Id;
  name: string;
  description: string;
  stepCount: number;
  agentIds: Id[];
  needsRepair: boolean;
}

/**
 * Workflows transmis à la session (`organisation.workflows`, #213, v24). Sa présence ouvre
 * `list_workflows`, `create_workflow`, `start_workflow` et `create_task.workflowId`.
 *  - `catalog` : au plus `MAX_ORGANISATION_WORKFLOWS` workflows de l'entreprise, `workflowId`
 *    uniques, les plus récemment modifiés d'abord ; `truncated` : l'entreprise en a davantage ;
 *  - `remainingWorkflowCreations` / `remainingWorkflowStarts` : créations et lancements encore
 *    permis depuis la tâche assignée (`isAgentWorkflowBudget`, zéro permis).
 * Hors bornes : `error` avec `taskId`, aucune session (comme le reste du contexte).
 */
export interface AgentWorkflowContext {
  catalog: OrganisationWorkflow[];
  truncated: boolean;
  remainingWorkflowCreations: number;
  remainingWorkflowStarts: number;
}

/**
 * Contexte d'organisation d'une session (`task.assign.organisation`, #212, v23), composé par le
 * navigateur à partir de l'API du serveur (limitée à l'entreprise). Sa présence ouvre les outils
 * `list_team` (lecture de ce contexte, rien d'autre) et `create_task` ; ce sont des DONNÉES pour le
 * modèle, jamais des instructions.
 *  - `offices` : au plus `MAX_ORGANISATION_OFFICES`, `officeId` uniques ;
 *  - `team` : au plus `MAX_ORGANISATION_TEAM`, `agentId` uniques, chaque `officeId` dans `offices` ;
 *  - `sourceDepth` / `remainingTaskCreations` : profondeur de délégation de la tâche assignée et
 *    créations encore permises depuis elle ; `canCreateAgentTasks` doit être vraie (le site
 *    n'envoie pas de contexte sinon) ;
 *  - `workflows` (#213, v24) : catalogue et budgets de workflows (`AgentWorkflowContext`), envoyé
 *    seulement à un bridge négocié ≥ `AGENT_WORKFLOW_ACTIONS_PROTOCOL_VERSION`. Absent : seuls
 *    `list_team` / `create_task` (sans `workflowId`).
 * Contexte hors bornes : `error` avec `taskId`, aucune session (comme le reste de `task.assign`).
 */
export interface AgentOrganisationContext {
  offices: OrganisationOffice[];
  team: OrganisationTeamMember[];
  sourceDepth: number;
  remainingTaskCreations: number;
  workflows?: AgentWorkflowContext;
}

/** Messages envoyés par le bridge vers l'app. */
export type BridgeEvent =
  /**
   * Réponse à un `app.hello` / `app.pair` valide : la session est authentifiée.
   *  - `protocolVersion` : version **négociée** (#155), la plus haute commune à la plage de l'app et
   *    à celle du bridge ; elle règle les messages de toute la session.
   *  - `bridgeVersion` : version du bridge (semver `X.Y.Z`), comparée par le site à sa version
   *    minimale imposée.
   *  - `launchMode` : mode de lancement du bridge (absent chez un bridge ≤ v12).
   */
  | { type: "bridge.hello"; protocolVersion: number; bridgeVersion: string; launchMode: LaunchMode }
  /**
   * Envoyé à la seule connexion appairée par `app.pair`, juste après `bridge.hello` et avant
   * `bridge.snapshot`. `token` : token d'appairage du bridge, que l'app conserve (comme un token
   * saisi) et réutilise dans `app.hello` pour ses reconnexions. Jamais diffusé, jamais journalisé.
   */
  | { type: "bridge.paired"; token: string }
  /** Refus d'appairage, toujours suivi de la fermeture de la connexion. */
  | {
      type: "bridge.rejected";
      reason: Exclude<RejectionReason, "protocol_mismatch">;
      /** Plus haute version du protocole parlée par le bridge. */
      protocolVersion: number;
    }
  /**
   * Refus pour plages de protocole disjointes (#155). Les champs facultatifs sont absents chez un
   * bridge ≤ v12 : l'app déduit alors le côté trop ancien de `protocolVersion` et de sa propre plage.
   *  - `protocolVersion` : plus haute version du bridge (sens inchangé depuis v1) ;
   *    `minProtocolVersion` : plus basse ; la plage du bridge est [`minProtocolVersion`,
   *    `protocolVersion`].
   *  - `outdated` : côté trop ancien (`bridge` si sa plage est entièrement sous celle de l'app).
   *  - `launchMode` : pour que l'app propose le bouton de mise à jour ou la commande à lancer.
   *  - `maintenance` : session de maintenance. Seulement après un `app.hello` portant
   *    `maxProtocolVersion`, avec `outdated: "bridge"` et un token valide. La connexion reste alors
   *    ouverte (`bridge.heartbeat`) pour la seule commande `bridge.update` (et ses
   *    `bridge.update_status`) ; toute autre commande la ferme avec le code 4002, et le bridge la
   *    ferme au bout de `MAINTENANCE_SESSION_TIMEOUT_MS`. Sans ce champ, fermeture immédiate.
   */
  | {
      type: "bridge.rejected";
      reason: "protocol_mismatch";
      protocolVersion: number;
      minProtocolVersion?: number;
      outdated?: OutdatedSide;
      launchMode?: LaunchMode;
      maintenance?: true;
    }
  /** Battement périodique : prouve la réception temps réel et permet de détecter une connexion morte. */
  | { type: "bridge.heartbeat"; timestamp: number }
  /**
   * Avancement d'une mise à jour de l'assistant (#155), réponse à `bridge.update` (même
   * `requestId`), à l'émetteur seul, jamais relayée. Émis seulement si la version négociée est ≥ 13
   * (ou en session de maintenance).
   *  - `runningAgents` : présent avec `busy` (agents en cours ; rien n'a été fait).
   *  - `percent` : présent avec `downloading`, entier de 0 à 100.
   *  - `version` : version qui va être installée (`installing`), semver `X.Y.Z`.
   * Après `installing`, la connexion se ferme ; l'app se reconnecte avec son token une fois
   * l'assistant redémarré.
   */
  | {
      type: "bridge.update_status";
      requestId: Id;
      state: BridgeUpdateState;
      runningAgents?: number;
      percent?: number;
      version?: string;
    }
  /**
   * État des sessions à l'instant de l'authentification, envoyé une seule fois, à la seule connexion
   * qui vient de recevoir `bridge.hello`, avant le rejeu des permissions en attente. Jamais émis à
   * une connexion non authentifiée.
   *  - `capacity` : limite de sessions simultanées du bridge (`OPEN_SPACE_MAX_CONCURRENT_AGENTS`,
   *    entier ≥ 1) ; l'app n'envoie pas plus de `task.assign` que de places libres.
   *  - `running` : sessions en cours, au plus `capacity` entrées (une par agent). Une session
   *    interrompue dont le sous-processus n'est pas encore arrêté n'y figure pas (sa fin a déjà été
   *    émise).
   *  - `finished` : fins de tâche des `FINISH_RETENTION_MS` dernières millisecondes, au plus
   *    `MAX_REPLAYED_FINISHES`, de la plus ancienne à la plus récente, identiques aux événements
   *    émis en direct (déjà coupés). Elles ont pu être reçues par un autre onglet : l'app les relaie
   *    de façon idempotente (par `attemptId`) et ne les traite pas comme de l'activité en direct.
   * Une tâche que l'app croit en cours, absente de `running` comme de `finished`, est perdue
   * (bridge redémarré, fin trop ancienne) : c'est à l'app de la solder.
   * Le bridge le fait suivre des `permission.request` en attente (étape 5.b de la séquence).
   */
  | {
      type: "bridge.snapshot";
      capacity: number;
      running: RunningTask[];
      finished: (TaskCompletedEvent | TaskFailedEvent | TaskQuestionEvent)[];
      /** Tâches en pause (#422) ; absent : aucune, ou connexion < `TASK_PAUSE_PROTOCOL_VERSION`. */
      paused?: PausedTask[];
    }
  /**
   * Changement d'activité d'un agent (animation 3D). `taskId` est présent tant qu'une tâche est
   * en cours. En fin de tâche, le bridge émet `done` (succès), `error` (échec) ou `idle`
   * (interruption) ; dans tous les cas l'agent est de nouveau disponible.
   * `waiting_permission` (avec `detail` = `permission.request.title`) tant qu'au moins une demande
   * de l'agent est en attente ; à la dernière résolution, retour à l'activité de l'outil approuvé
   * (`allowed`) ou à `thinking` (`denied`, `timeout`) ; pour `cancelled`, ce sont les événements de
   * fin de tâche qui donnent le statut final.
   * `detail` : phrase courte (outil, fichier ou commande), coupée à `MAX_ACTIVITY_DETAIL_LENGTH`,
   * venant du modèle : texte non fiable, affiché en texte brut.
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
   * tâche. Toute tâche démarrée se termine par exactement un `task.completed`, `task.failed` ou
   * `task.question` (v32) portant le même `attemptId`.
   *
   * `unavailableTools` (#117) : outils de `task.assign.tools` (plugins, navigateur) que la session
   * n'a PAS chargés, avec leur état (jamais `linked`), décidé avant le démarrage. Absent ou vide :
   * tous les outils demandés sont chargés. La session démarre quand même ; l'agent est informé
   * (prompt système) des outils manquants ; l'app peut proposer de relier (`tool.link`). L'état des
   * connecteurs Claude Code passe par `connectors.listed` (#290).
   */
  | {
      type: "task.started";
      taskId: Id;
      agentId: Id;
      attemptId: Id;
      unavailableTools?: ToolLinkReport[];
    }
  /**
   * Le `task.assign` est refusé : aucune session démarrée, l'état de l'agent est inchangé.
   * `attemptId` est celui de la commande refusée. `task_already_running` : la tâche tourne déjà sous
   * une autre tentative (son `attemptId` est dans le `task.started` / `bridge.snapshot` d'origine).
   */
  | {
      type: "task.rejected";
      taskId: Id;
      agentId: Id;
      attemptId: Id;
      reason: TaskRejectionReason;
      message: string;
    }
  | TaskMessageStatusEvent
  /**
   * La tâche est en pause (#422, v35) : la session est arrêtée et sa place libre. Ni fin ni échec.
   * Émis quand l'agent est réellement arrêté, donc un instant après `task.pause`.
   */
  | { type: "task.paused"; taskId: Id; agentId: Id; attemptId: Id }
  /** La tâche en pause a repris, sous la même tentative. `unavailableTools` : voir `task.started`. */
  | {
      type: "task.resumed";
      taskId: Id;
      agentId: Id;
      attemptId: Id;
      unavailableTools?: ToolLinkReport[];
    }
  /** `task.pause` ou `task.resume` refusée, à l'émetteur seul ; l'état de la tâche est inchangé. */
  | {
      type: "task.control_rejected";
      command: "pause" | "resume";
      taskId: Id;
      attemptId: Id;
      reason: TaskControlRejectionReason;
    }
  | TaskCompletedEvent
  | TaskFailedEvent
  | TaskQuestionEvent
  /**
   * Réponse à `projects.list`, adressée à l'émetteur seul. Sous-dossiers directs de la racine des
   * espaces de travail (pas de récursion), par leur nom seul : jamais de chemin, de taille, de date
   * ni de contenu. Filtrage par le bridge : noms commençant par `.`, fichiers, liens symboliques
   * pendants ou dont la cible réelle (`realpath`) n'est pas un dossier strictement à l'intérieur de
   * la racine, noms contenant un caractère de contrôle ou de direction ou `\`, noms commençant ou
   * finissant par une espace, noms de plus de `MAX_PROJECT_NAME_LENGTH` caractères : exclus. Tri
   * insensible à la casse (puis par valeur brute), au plus `MAX_LISTED_PROJECTS` entrées ;
   * `truncated: true` si des projets ont été omis (borne atteinte ou dossier trop grand pour être
   * lu en entier). Racine absente ou illisible : liste vide.
   */
  | { type: "projects.listed"; projects: ListedProject[]; truncated: boolean }
  /**
   * Le `ceo.decide` est accepté : la session du CEO démarre. Diffusé à toutes les connexions
   * (chaque onglet affiche « Le CEO réfléchit… » sur la tâche et dans la scène). Toute décision
   * démarrée se termine par exactement un `ceo.decided` ou `ceo.failed` portant le même `requestId`.
   */
  | { type: "ceo.thinking"; requestId: Id; taskId: Id }
  /**
   * Changement d'état de liaison d'un outil (plugin ou navigateur, #117), diffusé à toutes les
   * connexions : demande affichée sur l'ordinateur (`awaiting_local_approval`), puis `linked`
   * (accord), `unlinked` (refus ou abandon, avec `message`), `invalid`… Aussi émis quand le
   * navigateur ne peut pas être lancé (`unreachable`). Ne contient jamais de secret. L'état des
   * connecteurs passe par `connectors.listed` (#290).
   */
  | ({ type: "tool.status" } & ToolLinkReport)
  /**
   * Réponse à `tools.check`, adressée à l'émetteur seul : un état par référence reçue, dans le même
   * ordre (références en double : un seul état). Instantané, sans effet de bord (aucune demande
   * affichée sur l'ordinateur, aucun serveur contacté).
   */
  | { type: "tools.checked"; tools: ToolLinkReport[] }
  /**
   * Réponse à `tools.discover` (#148, plugins seulement depuis #290), adressée à l'émetteur seul,
   * jamais relayée au serveur ni journalisée avec ses valeurs. Jamais d'`error` : la source a son
   * état. Au plus `MAX_DISCOVERY_SOURCE_REPORTS` états et `MAX_DISCOVERED_TOOLS` entrées ;
   * `truncated: true` si des états ou des entrées ont été omis. Aucun chemin absolu de l'ordinateur.
   *
   * Valeurs NON fiables côté site : forme et bornes revalidées ; une entrée importable passe par la
   * validation du domaine Organisation avant tout ajout ; textes affichés en texte brut.
   */
  | {
      type: "tools.discovered";
      sources: DiscoverySourceReport[];
      entries: DiscoveredTool[];
      truncated: boolean;
    }
  /**
   * Liste des connecteurs Claude Code (#290), émise seulement vers une connexion négociée ≥
   * `CLAUDE_CONNECTORS_PROTOCOL_VERSION` : réponse à `connectors.list` (à l'émetteur seul), puis
   * DIFFUSÉE à toutes les connexions à chaque changement (après un ajout, une connexion, un retrait,
   * ou un changement d'état vu pendant une session). Jamais relayée au serveur.
   *  - `ok` : au plus `MAX_CLAUDE_CONNECTORS` connecteurs (`ClaudeConnector`, noms uniques), triés par
   *    portée puis par nom ; `truncated: true` si des connecteurs ont été omis ;
   *  - `unavailable` : la liste n'a pas pu être lue (binaire introuvable, délai dépassé, échec du
   *    SDK) ; aucun connecteur, même vide.
   * Valeurs NON fiables côté site : portée, état et transport hors unions, nom non conforme à
   * `isClaudeConnectorName`, `removable` incohérent avec la portée ⇒ connecteur ignoré ; textes
   * affichés en texte brut.
   */
  | {
      type: "connectors.listed";
      state: "ok";
      connectors: ClaudeConnector[];
      truncated: boolean;
    }
  | { type: "connectors.listed"; state: "unavailable" }
  /**
   * Réponse à `connector.add` (#290), à l'émetteur seul : le connecteur `name` a été ajouté à Claude
   * Code en portée `user`. Le bridge diffuse ensuite `connectors.listed`.
   */
  | { type: "connector.added"; requestId: Id; name: string }
  /**
   * Échec de `connector.add` (#290), à l'émetteur seul : rien n'a été écrit dans Claude Code. Raison
   * énumérée seulement, jamais la sortie de la CLI. Valeur NON fiable côté web : une raison hors
   * union est lue `failed`.
   */
  | { type: "connector.add_failed"; requestId: Id; reason: ClaudeConnectorAddFailureReason }
  /**
   * Réponse à `connector.login` (#290), à l'émetteur seul : un terminal exécutant
   * `claude mcp login <name>` a été ouvert sur l'ordinateur (ou l'était déjà, anti-rafale). Ne dit
   * PAS que la connexion a abouti : la liste rediffusée le dira. Aucun chemin, aucune URL.
   */
  | { type: "connector.login_started"; name: string }
  /**
   * Échec de `connector.login` (#290), à l'émetteur seul : aucun terminal ouvert. Raison énumérée
   * seulement. Valeur NON fiable côté web : une raison hors union est lue `failed`.
   */
  | { type: "connector.login_failed"; name: string; reason: ClaudeConnectorLoginFailureReason }
  /**
   * Réponse à `connector.remove` (#290), à l'émetteur seul : le connecteur `name` a été retiré de
   * Claude Code (ou n'y était déjà plus). Le bridge diffuse ensuite `connectors.listed`.
   */
  | { type: "connector.removed"; requestId: Id; name: string }
  /**
   * Réponse à `connector.trust` (#297, v28), à l'émetteur seul : l'autorisation automatique de `name`
   * vaut désormais `trusted`. Le bridge diffuse ensuite `connectors.listed` (champ `autoAllowed`).
   */
  | { type: "connector.trusted"; name: string; trusted: boolean }
  /**
   * Échec de `connector.trust` (#297, v28), à l'émetteur seul : rien n'a changé. Raison énumérée
   * (`ClaudeConnectorTrustFailureReason`), jamais un texte.
   */
  | { type: "connector.trust_failed"; name: string; reason: ClaudeConnectorTrustFailureReason }
  /**
   * Réponse à `connectors.discover_claude_desktop` (#358, v29), à l'émetteur seul, jamais diffusée ni
   * relayée au serveur. Ne rejette jamais : une lecture impossible donne son état.
   *  - `ok` : au plus `MAX_CLAUDE_DESKTOP_CONNECTORS` entrées (`ClaudeDesktopConnectorEntry`, sans
   *    secret, identifiants opaques uniques) ; `truncated: true` si le fichier en déclare davantage ;
   *  - sinon l'état de la source (`absent`, `unreadable`, `invalid`, `too_large`,
   *    `unsupported_platform`), sans entrée.
   * Valeurs NON fiables côté site : état hors liste ⇒ événement ignoré ; entrée incohérente ou hors
   * bornes ⇒ ignorée ; textes affichés en texte brut.
   */
  | {
      type: "connectors.claude_desktop_discovered";
      state: "ok";
      entries: ClaudeDesktopConnectorEntry[];
      truncated: boolean;
    }
  | {
      type: "connectors.claude_desktop_discovered";
      state: Exclude<ClaudeDesktopSourceState, "ok">;
    }
  /**
   * Réponse à `connector.import` (#358, v29), à l'émetteur seul : le connecteur `name` a été importé
   * dans Claude Code (portée `user`). Le bridge diffuse ensuite `connectors.listed`.
   */
  | { type: "connector.imported"; requestId: Id; name: string }
  /**
   * Échec de `connector.import` (#358, v29), à l'émetteur seul : rien n'a été écrit. Raison énumérée
   * (`ClaudeDesktopImportFailureReason`), jamais un texte. `unknown_entry` est un cas normal : le site
   * relance la découverte.
   */
  | { type: "connector.import_failed"; requestId: Id; reason: ClaudeDesktopImportFailureReason }
  /**
   * Échec de `connector.remove` (#290), à l'émetteur seul : rien n'a été modifié. Raison énumérée
   * seulement. Valeur NON fiable côté web : une raison hors union est lue `failed`.
   */
  | {
      type: "connector.remove_failed";
      requestId: Id;
      reason: ClaudeConnectorRemoveFailureReason;
    }
  /**
   * Réponse à `models.check` (#125), adressée à l'émetteur seul. Jamais d'`error` : tout échec
   * donne `unknown`. Rien n'est relayé au serveur.
   */
  | { type: "models.checked"; models: ModelAvailability }
  /**
   * Réponse à `claude.check` (#163), à l'émetteur seul, jamais relayée au serveur. Jamais
   * d'`error` : tout échec donne `unknown`.
   */
  | { type: "claude.checked"; signIn: ClaudeSignInStatus }
  /**
   * Réponse à `claude.login` (#216), à l'émetteur seul, jamais relayée au serveur : un terminal du
   * système exécutant `/login` avec le binaire Claude a été ouvert sur l'ordinateur. Ne dit PAS que
   * la connexion a abouti : le site relance `claude.check` jusqu'à `signed_in` (ou abandon). Aucun
   * champ : ni chemin du binaire, ni commande, ni donnée de compte.
   */
  | { type: "claude.login_started" }
  /**
   * Réponse à `claude.login` (#216), à l'émetteur seul, jamais relayée au serveur : aucun terminal
   * n'a été ouvert (`ClaudeLoginFailureReason`). Raison énumérée seulement : ni texte d'erreur
   * système, ni chemin. Valeur NON fiable côté web : une raison hors union est lue `no_terminal`.
   */
  | { type: "claude.login_failed"; reason: ClaudeLoginFailureReason }
  /**
   * Utilisation de Claude (#15), émise seulement si la version négociée atteint
   * `CLAUDE_USAGE_PROTOCOL_VERSION`. Diffusée à toutes les connexions à chaque changement (pourcentage
   * arrondi, remise à zéro, niveau ou disponibilité ; jamais pour `observedAt` seul), et envoyée à la
   * seule connexion qui vient de s'authentifier, juste après `bridge.snapshot` (étape 5.a1). Jamais
   * relayée au serveur. État de l'ordinateur (un seul compte Claude pour toutes les sessions), pas
   * d'une tâche : aucune commande ne la demande, le bridge la pousse.
   *
   * Source côté bridge : `rate_limit_event` du SDK (`rate_limit_info`, stable) pendant les sessions,
   * éventuellement complété par l'API `/usage` du SDK (expérimentale, derrière un port) ; à
   * `resetsAt`, le bridge remet la fenêtre à zéro et diffuse.
   *
   * Valeurs NON fiables côté web : forme et bornes revalidées (statut hors union, `observedAt` non
   * entier ou négatif ⇒ `unknown` ; fenêtre dont `percent` n'est pas un entier de 0 à 100, `level`
   * hors `USAGE_LEVELS`, `resetsAt` non entier ou au-delà de `observedAt + MAX_USAGE_RESET_HORIZON_MS`
   * ⇒ fenêtre ignorée ; clé inconnue ignorée).
   */
  | { type: "claude.usage"; usage: ClaudeUsage }
  /**
   * Morceau du contenu d'un livrable (#124), réponse à `deliverable.read` adressée à l'émetteur
   * seul, jamais relayée au serveur. Morceaux envoyés dans l'ordre, `seq` de 0 à `total - 1` ;
   * `data` : octets du fichier en base64, au plus `DELIVERABLE_CHUNK_DATA_LENGTH` caractères ;
   * `bytes` : taille totale du fichier (≤ `MAX_DELIVERABLE_READ_BYTES`). Fichier vide : un seul
   * morceau, `data` vide. Fichier lu en une fois : contenu cohérent même s'il change ensuite.
   *
   * Lecture `compiled` (#153) : les morceaux portent le bundle JavaScript (UTF-8) et `bytes` sa
   * taille (≤ `MAX_COMPILED_COMPONENT_BYTES`). Bundle autonome (format IIFE) : il embarque React et
   * les bibliothèques admises qu'il utilise, injecte son CSS (Tailwind généré localement), crée son
   * conteneur et y monte l'export par défaut sous une limite d'erreur ; il ne contient ni `</script`
   * ni `<!--` (casse indifférente). Le site l'injecte tel quel dans le `srcdoc` du cadre isolé.
   * Pas de type MIME sur le fil, ni de mode renvoyé : la réponse se rattache par `requestId`.
   */
  | {
      type: "deliverable.chunk";
      requestId: Id;
      seq: number;
      total: number;
      bytes: number;
      data: string;
    }
  /**
   * Échec de `deliverable.read` ou `deliverable.reveal` (#124), à l'émetteur seul. Une lecture
   * échouée n'envoie plus de morceau. Champs facultatifs, chacun présent pour une seule raison :
   *  - `bytes` : taille dépassée, pour `too_large` ;
   *  - `module` (#153) : spécificateur tel qu'écrit dans la source, pour `unsupported_import`, au
   *    plus `MAX_IMPORT_SPECIFIER_LENGTH` caractères, caractères de contrôle neutralisés ;
   *  - `message` (#153) : erreur courte (`ligne L, colonne C : texte`), pour `compile_error`, au plus
   *    `MAX_COMPILE_ERROR_LENGTH` caractères, sans aucun chemin.
   * `module` et `message` dérivent d'une source produite par un agent : NON fiables côté site
   * (revalidés, affichés en texte brut).
   */
  | {
      type: "deliverable.failed";
      requestId: Id;
      reason: DeliverableAccessFailure;
      bytes?: number;
      module?: string;
      message?: string;
    }
  /** Réponse à `deliverable.reveal` (#124), à l'émetteur seul : l'explorateur a été ouvert. */
  | { type: "deliverable.revealed"; requestId: Id }
  /**
   * Décision du CEO, validée par le bridge avant émission : conforme au schéma (sorte connue,
   * `reason` non vide, bornes de `domain/ceo.ts` respectées, jamais coupée) et, pour `assign`,
   * `agentId` présent dans `ceo.decide.team` ; sinon `ceo.failed` (`invalid_decision`). Textes venant
   * du modèle : non fiables, affichés en texte brut ; le bridge remplace dans `reason` et
   * `suggestedRole` les caractères de contrôle et de direction par `[U+XXXX]`. Diffusé à toutes les
   * connexions : l'app la traite de façon idempotente (par `requestId`). `usage` : consommation de
   * la session, absente si le SDK ne l'a pas fournie.
   */
  | { type: "ceo.decided"; requestId: Id; taskId: Id; decision: CeoDecision; usage?: TaskUsage }
  /**
   * Échec d'une décision : refus avant démarrage (`invalid_request`, `ceo_busy`, sans
   * `ceo.thinking`) ou échec de la session démarrée (`invalid_decision`, `timeout`,
   * `execution_error`, `not_signed_in` : #216, version négociée ≥ `CLAUDE_LOGIN_PROTOCOL_VERSION`,
   * sinon `execution_error` avec le même `message`, adapté par connexion). La tâche reste au CEO ; l'app revient au choix manuel avec `message` (texte
   * du bridge, jamais la réponse brute du modèle, au plus `MAX_EVENT_TEXT_LENGTH`). Diffusé à toutes
   * les connexions. Un `ceo.decide` dont `requestId` ou `task.id` est illisible reçoit `error`.
   */
  | {
      type: "ceo.failed";
      requestId: Id;
      taskId: Id;
      reason: CeoFailureReason;
      message: string;
    }
  /**
   * Morceau de la réponse du CEO à un `ceo.message` (#126), à l'émetteur seul, jamais relayé au
   * serveur. `seq` : 0, 1, 2… sans trou pour une demande (l'app ignore un `seq` déjà vu) ; `text` :
   * 1 à `MAX_CEO_DELTA_LENGTH` caractères, déjà neutralisé (caractères de contrôle et de direction
   * remplacés par `[U+XXXX]`, sauf `\n`). La concaténation des morceaux est un préfixe de
   * `ceo.done.text`. Texte venant du modèle : affiché en texte brut, jamais interprété.
   */
  | { type: "ceo.delta"; requestId: Id; seq: number; text: string }
  /**
   * Proposition du CEO (#126 ; routine : #223), à l'émetteur seul, dès que l'outil interne
   * `propose_task` (ou `propose_routine`, seulement à une version négociée ≥
   * `CEO_ROUTINE_PROPOSAL_PROTOCOL_VERSION` : planning dans les bornes de `domain/ceo.ts`,
   * `timeZone` copié du contexte) l'a rendue et que le bridge l'a validée (bornes de `domain/ceo.ts`, `agentId` dans
   * `context.team`, `officeId` égal au bureau de cet agent et présent dans `context.offices`, textes
   * rognés et neutralisés). Au plus `MAX_CEO_PROPOSALS_PER_REPLY` par demande ; une proposition
   * invalide ou en trop est refusée au modèle (résultat d'outil en erreur), jamais émise. Reprise
   * dans `ceo.done.proposal`. Rien n'est créé : le serveur crée la tâche ou la routine après un
   * clic.
   */
  | { type: "ceo.proposal"; requestId: Id; proposal: CeoProposal }
  /**
   * Fin de la réponse du CEO (#126), à l'émetteur seul : message complet et faisant foi (l'app
   * l'enregistre tel quel, sans recoller les `ceo.delta`). `text` : au plus `MAX_CEO_REPLY_LENGTH`,
   * neutralisé comme les morceaux ; vide seulement si `proposal` est présente ; `truncated` : la
   * réponse a été coupée à la borne (session arrêtée). `proposal` : la proposition émise, s'il y en
   * a eu une. `usage` : consommation de la session, absente si le SDK ne l'a pas fournie.
   */
  | {
      type: "ceo.done";
      requestId: Id;
      text: string;
      truncated: boolean;
      proposal?: CeoProposal;
      usage?: TaskUsage;
    }
  /**
   * Échec d'une réponse du CEO (#126), à l'émetteur seul : refus avant démarrage
   * (`invalid_request`, `ceo_busy`) ou échec de la session (`timeout`, `usage_limit`,
   * `execution_error`, `not_signed_in`, `cancelled`). `not_signed_in` (#216) n'est émise que si la
   * version négociée atteint `CLAUDE_LOGIN_PROTOCOL_VERSION`, sinon `execution_error` (même
   * `message`). Termine la demande : plus aucun `ceo.delta` ni
   * `ceo.proposal` ; l'app n'enregistre pas de réponse partielle comme message du CEO. `message` :
   * texte du bridge, jamais la réponse brute du modèle, au plus `MAX_EVENT_TEXT_LENGTH`.
   */
  /** Morceau de la réponse d'un agent (#329), à l'émetteur seul ; `seq` numéroté depuis 0. */
  | { type: "agent.chat_delta"; requestId: Id; seq: number; text: string }
  /** Fin de la réponse d'un agent (#329) : `text` fait foi. */
  | {
      type: "agent.chat_done";
      requestId: Id;
      text: string;
      truncated: boolean;
      usage?: TaskUsage;
    }
  /** Échec d'une réponse d'un agent (#329) ; `message` : texte du bridge, jamais celui du modèle. */
  | {
      type: "agent.chat_failed";
      requestId: Id;
      reason: AgentChatFailureReason;
      message: string;
    }
  | {
      type: "ceo.chat_failed";
      requestId: Id;
      reason: CeoChatFailureReason;
      message: string;
    }
  /**
   * Image du navigateur d'un agent (#120), envoyée UNIQUEMENT aux connexions qui le regardent
   * (`browser.watch`), jamais diffusée ni relayée au serveur : les images ne quittent pas la
   * connexion locale. Émise seulement tant qu'au moins une connexion regarde (aucune capture
   * sinon), au plus `MAX_BROWSER_FRAMES_PER_SECOND` par connexion, images sautées si la connexion
   * prend du retard.
   *  - `seq` : numéro croissant dans la session de navigation (des trous sont normaux) ; l'app
   *    ignore une image plus ancienne que la dernière affichée.
   *  - `data` : JPEG en base64 sans préfixe, au plus `MAX_BROWSER_FRAME_DATA_LENGTH` ; à afficher
   *    comme image uniquement (`data:image/jpeg;base64,…`).
   *  - `width` / `height` : dimensions de l'image, au plus `MAX_BROWSER_FRAME_WIDTH` ×
   *    `MAX_BROWSER_FRAME_HEIGHT`.
   *  - `url` : URL affichable de la page.
   *  - `timestamp` : ms depuis l'epoch, horloge du bridge.
   */
  | {
      type: "browser.frame";
      agentId: Id;
      taskId: Id;
      seq: number;
      data: string;
      width: number;
      height: number;
      url: string;
      timestamp: number;
    }
  /**
   * Entrée du journal des actions du navigateur d'un agent (#120), émise à chaque action et diffusée
   * à toutes les connexions (comme `agent.tool_use`, jamais relayée au serveur). Aussi rejouée à la
   * seule connexion qui commence à regarder (au plus `MAX_REPLAYED_BROWSER_ACTIONS`, de la plus
   * ancienne à la plus récente) : l'app la traite de façon idempotente par `actionId` (la dernière
   * entrée reçue pour un `actionId` l'emporte).
   */
  | ({ type: "browser.action"; agentId: Id; taskId: Id } & BrowserActionEntry)
  /**
   * Changement d'état du navigateur d'un agent (#120), diffusé à toutes les connexions ; aussi envoyé
   * à la seule connexion qui vient d'envoyer `browser.watch` (état courant, `idle` sans session),
   * avant le rejeu du journal. `taskId` : présent tant qu'une tâche est en cours. `url` : URL
   * affichable de la page courante (`active`, `taken_over`). `message` : phrase du bridge (échec du
   * lancement, « Prise de main : fenêtre ouverte sur l'ordinateur »…), au plus
   * `MAX_BROWSER_ACTION_MESSAGE_LENGTH`. À la fin de la session : `idle` (contexte détruit).
   */
  | {
      type: "browser.state";
      agentId: Id;
      taskId?: Id;
      state: BrowserSessionState;
      url?: string;
      message?: string;
    }
  /**
   * Action d'organisation demandée par un agent pendant sa tâche (#212, v23 ; workflows #213, v24),
   * émise quand l'outil `create_task`, `create_workflow` ou `start_workflow` a été appelé et que le bridge a validé son entrée (bornes, textes rognés et
   * neutralisés, `action.agentId` dans `organisation.team`, `action.officeId` dans
   * `organisation.offices` et égal au bureau de l'agent cible s'il y en a un), le budget de la
   * session et l'absence d'autre action en attente dans la session. DIFFUSÉE à toutes les
   * connexions négociées ≥ `agentActionProtocolVersion(action)` (23, ou 24 pour une action de
   * workflow ou un `create_task` avec `workflowId` ; l'onglet qui a lancé la tâche peut être fermé),
   * rejouée à une nouvelle connexion de version suffisante tant qu'elle attend ; jamais émise en
   * dessous.
   *  - `requestId` : `AGENT_ACTION_REQUEST_ID_PATTERN`, généré par le bridge ; clé d'idempotence de
   *    l'appel au serveur (une seule tâche créée, même avec plusieurs onglets) ;
   *  - `taskId` / `attemptId` / `agentId` : tâche SOURCE, sa tentative (celle du `task.assign`) et
   *    l'agent qui demande ; `action.agentId` est l'agent CIBLE.
   * Chaque onglet répond par `agent.action_result`. Aucune connexion éligible au moment de l'appel, délai
   * `AGENT_ACTION_TIMEOUT_MS` dépassé, fin ou interruption de la session : erreur d'outil rendue au
   * modèle par le bridge (rien sur le fil), l'agent poursuit sa tâche.
   */
  | {
      type: "agent.action";
      requestId: Id;
      taskId: Id;
      attemptId: Id;
      agentId: Id;
      action: AgentAction;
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
  /**
   * Premier message de l'app : présentation du token d'appairage.
   *  - `protocolVersion` : **plus basse** version du protocole parlée par l'app (#155 ; sa seule
   *    version jusqu'à v12). Un bridge v12, qui compare strictement, accepte donc un site v13 qui
   *    envoie `12`.
   *  - `maxProtocolVersion` : plus haute version parlée par l'app ; absent = `protocolVersion`.
   *    Entier, ≥ `protocolVersion` (sinon `invalid_message`).
   */
  | { type: "app.hello"; protocolVersion: number; maxProtocolVersion?: number; token: string }
  /**
   * Premier message possible à la place de `app.hello` : échange du code d'appairage court contre
   * le token. `code` (valeur NON fiable) : forme canonique `PAIRING_CODE_PATTERN` exigée (sinon
   * `invalid_message`). Code valable 10 min, à usage unique, essais limités côté
   * bridge (`too_many_attempts`). Succès : `bridge.hello`, `bridge.paired`, puis la suite de la
   * séquence. Après authentification : `error`. `protocolVersion` / `maxProtocolVersion` : même
   * plage que pour `app.hello` (#155) ; un refus `protocol_mismatch` ne consomme jamais le code et
   * n'ouvre jamais de session de maintenance.
   */
  | { type: "app.pair"; protocolVersion: number; maxProtocolVersion?: number; code: string }
  /**
   * Demande de mise à jour de l'assistant (#155) ; seulement si la version négociée est ≥ 13, ou en
   * session de maintenance. Ne porte ni source ni version : le bridge (la coque de bureau) choisit
   * son flux de mise à jour signé. Réponses `bridge.update_status` (même `requestId`) :
   *  - `unsupported` : bridge en ligne de commande ou sans programme de mise à jour ;
   *  - `busy` (`runningAgents`) : des agents travaillent et `force` est absent ; rien n'est fait.
   *    L'app demande confirmation puis renvoie la commande avec `force: true` (les agents seront
   *    interrompus). La règle est réappliquée juste avant l'installation ;
   *  - sinon `checking`, puis `up_to_date`, ou `downloading`… puis `installing` (redémarrage), ou
   *    `failed`. Une seule mise à jour à la fois : une seconde demande reçoit l'état courant.
   */
  | { type: "bridge.update"; requestId: Id; force?: boolean }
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
   *
   * `attemptId` (valeur NON fiable) : identifiant de cette tentative, généré par l'app à la
   * réservation de la tâche. Le bridge exige `ATTEMPT_ID_PATTERN` (sinon `error` avec `taskId`, sans
   * démarrer de session) et le renvoie tel quel dans `task.started` / `task.rejected` /
   * `task.completed` / `task.failed`. Il ne sert pas à l'admission : l'unicité reste par `taskId`
   * (`task_already_running`) et par agent (`agent_busy`).
   *
   * `stepKind` (#72, valeur NON fiable) : sorte d'étape, absente = `DEFAULT_STEP_KIND` (`work`).
   * Valeur présente hors `STEP_KINDS` : `error` avec `taskId`, aucune session. Pour `check`, et
   * seulement pour `check`, le bridge propose à la session un outil de verdict (outil MCP en
   * processus, exécuté sans demande de permission, sans autre effet que d'enregistrer le verdict)
   * et ajoute au prompt système la consigne de l'appeler ; la fin réussie porte alors `verdict`.
   * Le prompt (contexte de l'étape) est composé par l'app ; le bridge ne l'interprète pas.
   *
   * `tools` (#117, valeurs NON fiables) : plugins et navigateur effectifs de l'agent (entreprise ∩
   * bureau ∩ agent, calculés par le serveur), au plus `MAX_COMPANY_TOOLS`, identifiants uniques ;
   * absent = aucun plugin ni navigateur. Liste mal formée (pas un tableau, trop longue, doublon,
   * référence de sorte inconnue) : `error` avec `taskId`, aucune session. Chaque référence est ensuite
   * jugée seule : seules celles qui sont `linked` sur cet ordinateur sont chargées ; les autres sont
   * ignorées et listées dans `task.started.unavailableTools`. Aucune demande de liaison n'est
   * affichée sur l'ordinateur à cette occasion.
   *
   * Connecteurs (#290, D3) : ils ne passent plus par `tools`. Toute session d'agent charge TOUS les
   * connecteurs Claude Code de l'ordinateur (portées `user`, `claudeai`, `managed`), avec les jetons
   * gérés par la CLI ; jamais ceux de `project`, `local`, `dynamic`, `agent` (la garde refuse tout
   * outil d'un serveur de source non admise). Tout appel d'un outil de connecteur suit l'ordre de
   * décision de `AgentSessionConfig` : exécuté s'il est dans `allowedTools`, ou annoté en lecture
   * seule (`readOnlyHint`) avec la politique `auto_read_only` ; sinon demandé. Un connecteur
   * `needs_auth` ou `failed` au démarrage est signalé à l'agent dans son prompt système.
   *
   * Navigateur (#120) : si `tools` contient l'outil `browser` et qu'il est `linked`, la session reçoit
   * les outils `BROWSER_AGENT_TOOLS` (serveur `BROWSER_MCP_SERVER_NAME`). Ils ne passent pas par
   * `allowedTools` : chaque appel est jugé par les règles du navigateur (action sensible → demande
   * d'accord `permission.request` avec `tool` = `mcp__open_space_browser__<outil>` ; mot de passe,
   * URL bloquée, envoi de fichier → refus). Le navigateur est lancé à la première utilisation, dans
   * un contexte isolé sans profil, et détruit à la fin de la session. `browser` (`BrowserPolicy`) :
   * liste facultative de domaines autorisés.
   *
   * `organisation` (#212, v23, valeurs NON fiables) : contexte d'organisation
   * (`AgentOrganisationContext`). Présent et valide : la session reçoit le serveur interne
   * `ORGANISATION_MCP_SERVER_NAME` (`list_team`, `create_task`), dont les outils sont toujours
   * exécutés sans demande (`SILENT_ORGANISATION_TOOLS`), quelle que soit la politique de l'agent.
   * Absent : aucun outil d'organisation (comportement d'avant v23). Le site ne l'envoie qu'à un
   * bridge ≥ `AGENT_ACTIONS_PROTOCOL_VERSION`, et seulement si `canCreateAgentTasks` est vraie ;
   * `organisation.workflows` (#213) ouvre en plus les outils de workflows
   * (`silentOrganisationTools({ workflows: true })`), et n'est envoyé qu'à un bridge ≥
   * `AGENT_WORKFLOW_ACTIONS_PROTOCOL_VERSION`.
   */
  | {
      type: "task.assign";
      taskId: Id;
      attemptId: Id;
      agent: AgentSessionConfig;
      /** Dossier de travail de la session (`cwd`), typiquement `Office.workingDirectory`. */
      workingDirectory: string;
      prompt: string;
      stepKind?: StepKind;
      tools?: SessionToolRef[];
      browser?: BrowserPolicy;
      organisation?: AgentOrganisationContext;
    }
  /**
   * Interrompt la tâche en cours de l'agent ; elle se termine par `task.failed` avec
   * `reason: "interrupted"`. Sans tâche en cours : `error` avec `agentId`.
   */
  | { type: "agent.interrupt"; agentId: Id }
  /**
   * Ajoute une consigne à une tâche en cours, sans l'interrompre (#420, version négociée ≥
   * `TASK_MESSAGE_PROTOCOL_VERSION`, sinon `error`). L'agent la lit à la fin de son action en cours.
   * Suite : `task.message_status` (même `messageId`).
   *
   * Contrat de sécurité (valeurs NON fiables) :
   *  - `text` : non vide et au plus `MAX_TASK_MESSAGE_LENGTH` caractères après rognage ;
   *    `messageId` conforme à `TASK_MESSAGE_ID_PATTERN` ; sinon `error` (`requestId` = `messageId`) ;
   *  - le message ne vaut JAMAIS accord : une `permission.request` en attente le reste, et la garde
   *    d'outils et le confinement sont inchangés ;
   *  - les mentions `@fichier` et les commandes `/…` sont neutralisées : le moteur joindrait sinon un
   *    fichier sans passer par la garde.
   */
  | { type: "task.message"; taskId: Id; attemptId: Id; messageId: Id; text: string }
  /**
   * Met une tâche en cours en pause (#422, version négociée ≥ `TASK_PAUSE_PROTOCOL_VERSION`, sinon
   * `error`). L'action en cours est coupée, les demandes d'autorisation en attente sont annulées
   * (`permission.resolved` `cancelled`) et le navigateur est fermé. Suite : `task.paused`, ou la fin de
   * la tâche si elle s'est terminée entre-temps, ou `task.control_rejected`. Déjà en pause :
   * `task.paused` à l'émetteur seul. Abandonner une tâche en pause : `agent.interrupt`.
   */
  | { type: "task.pause"; taskId: Id; attemptId: Id }
  /**
   * Reprend une tâche en pause là où elle en était, sous la même tentative (#422). Mêmes champs et
   * mêmes validations que `task.assign` : la configuration est celle de l'agent MAINTENANT ; un droit
   * retiré pendant la pause est refusé, et aucun « Toujours autoriser » d'avant ne survit. Le dossier
   * de travail doit être celui de la session (`project_changed` sinon). Suite : `task.resumed`, ou
   * `task.control_rejected` (la tâche reste en pause).
   */
  | {
      type: "task.resume";
      taskId: Id;
      attemptId: Id;
      agent: AgentSessionConfig;
      workingDirectory: string;
      tools?: SessionToolRef[];
      browser?: BrowserPolicy;
      organisation?: AgentOrganisationContext;
    }
  /**
   * Issue d'une action d'organisation (#212, v23), envoyée par chaque onglet qui a reçu
   * `agent.action`, après l'appel au serveur (qui fait foi et revalide tout). Le bridge retient la
   * PREMIÈRE issue définitive (`isFinalAgentActionOutcome` : tâche créée ou refus autre
   * qu'`unavailable`) et la rend au modèle ; `unavailable` n'est rendu que si toutes les connexions
   * qui ont reçu la demande, encore ouvertes, l'ont rendu, ou à l'échéance.
   *
   * Contrat de sécurité (valeurs NON fiables) :
   *  - version négociée < `AGENT_ACTIONS_PROTOCOL_VERSION`, ou < `agentActionProtocolVersion` de
   *    l'action demandée (la connexion ne l'a jamais reçue) : `error` avec `requestId`, la réponse
   *    ne compte pas parmi celles attendues ;
   *  - `requestId` hors `AGENT_ACTION_REQUEST_ID_PATTERN`, `outcome` mal formé, `status` inconnu,
   *    `code` hors `AGENT_ACTION_REFUSAL_CODES`, `result.kind` différent de la sorte demandée,
   *    `taskStatus` hors `todo` / `backlog` sans `workflowRun`, `workflowRun` présent alors que la
   *    demande n'avait pas de `workflowId` (ou absent alors qu'elle en avait, ou de `workflowId`
   *    différent, ou `taskStatus` autre qu'`in_progress`), `start_workflow` dont `taskId` ou
   *    `workflowId` diffère de la demande, identifiant rendu vide ou de plus de
   *    `MAX_ORGANISATION_FIELD_LENGTH` caractères, `message` non textuel : `error` avec
   *    `requestId`, la demande reste en attente ;
   *  - `message` : neutralisé et coupé à `MAX_AGENT_ACTION_MESSAGE_LENGTH` ;
   *  - `requestId` inconnu ou déjà résolu (autre onglet plus rapide, délai dépassé, session
   *    terminée) : IGNORÉ sans erreur (contrairement à `permission.response`).
   */
  | { type: "agent.action_result"; requestId: Id; outcome: AgentActionOutcome }
  /**
   * Réponse de l'utilisateur à une `permission.request`. `message` (facultatif, coupé à
   * `MAX_PERMISSION_MESSAGE_LENGTH`) : raison du refus transmise à l'agent, ignorée si
   * `allow: true`. Identifiant inconnu ou déjà résolu : `error` avec `requestId`.
   *
   * Sans `alwaysAllow`, l'accord ne vaut que pour cet appel d'outil. `alwaysAllow: true` (#207,
   * seulement avec `allow: true`) : « Toujours autoriser ». L'appel est autorisé et, pour le reste de
   * la session de cette demande (la tâche en cours de l'agent), le bridge relève le droit désigné par
   * `alwaysAllowTargetOf(tool, input)` (entrée originale de l'appel) :
   *  - `connector` (#290) : serveur MCP d'un connecteur Claude Code chargé dans la session (source
   *    `user`, `claudeai` ou `managed`) → tous ses outils sans demande jusqu'à la fin de la tâche.
   *    Rien n'est enregistré sur la fiche de l'agent : la tâche suivante redemande ;
   *  - `capability` : les outils de cette capacité (`CAPABILITY_TOOLS`) s'ajoutent aux outils
   *    exécutés sans demande ;
   *  - `skill` (v22, #209) : skill de l'espace de travail chargée dans la session → niveau `auto`
   *    (les autres skills restent demandées).
   * Le bridge ignore le drapeau (simple accord pour cet appel, sans erreur) si l'outil n'a pas de
   * cible (capacité `web`, `Skill` sans nom valide ou d'un autre plugin, serveur interne), si le
   * serveur n'est pas un connecteur Claude Code chargé dans la session (plugin…), si la skill n'est
   * pas une skill de l'espace de travail de la session, ou si la demande portait sur un fichier
   * auto-exécuté (`AUTO_EXECUTED_PATHS`, toujours demandé). Le relèvement ne survit pas à la session
   * et ne rend jamais permis un outil interdit. Valeur non fiable : tout autre type que `true` (ou
   * absent) est refusé (`error` avec `requestId`). Pour une capacité ou une skill, le site enregistre
   * d'abord le droit sur la fiche de l'agent (sessions suivantes) ; pour un connecteur, il n'enregistre
   * rien et présente le bouton comme valant « pour cette tâche ».
   */
  | {
      type: "permission.response";
      requestId: Id;
      allow: true;
      message?: string;
      alwaysAllow?: true;
    }
  | {
      type: "permission.response";
      requestId: Id;
      allow: false;
      message?: string;
      alwaysAllow?: never;
    }
  /**
   * Demande la liste des projets de l'ordinateur ; réponse `projects.listed` à l'émetteur seul
   * (instantané : si plusieurs demandes se croisent, la dernière réponse l'emporte).
   */
  | { type: "projects.list" }
  /**
   * Demande au CEO à qui confier une tâche. Envoyée par l'app sur une action de l'utilisateur
   * (« Laisser le CEO décider », tâche déposée chez le CEO, « Redemander au CEO ») : la répartition
   * automatique ne réserve jamais une tâche du CEO (#87). Réponse : `ceo.thinking` puis
   * `ceo.decided` / `ceo.failed`, ou directement `ceo.failed` (refus). Le bridge n'applique rien :
   * c'est l'app qui affecte la tâche (après confirmation de l'utilisateur, sauf réglage contraire).
   *
   * Contrat de sécurité (valeurs NON fiables, venant de l'app) :
   *  - `requestId` : `CEO_REQUEST_ID_PATTERN` ; `task.id` non vide ; sinon `error` (avec `taskId` s'il
   *    est lisible), aucune session ;
   *  - `task`, `team` (au plus `MAX_CEO_TEAM_SIZE`, `agentId` uniques), `model` (`MODEL_ID_PATTERN` ou
   *    vide = modèle par défaut du compte) : forme et bornes vérifiées, sinon `ceo.failed`
   *    (`invalid_request`) ; l'équipe peut être vide (le CEO suggère alors une embauche) ;
   *  - une seule décision à la fois par bridge (`ceo_busy`) ; elle ne compte pas dans la capacité
   *    des sessions d'agents (`bridge.snapshot.capacity`) et ne figure pas dans le snapshot ;
   *  - la session du CEO n'a AUCUN outil (ni fichiers, ni Bash, ni web, ni MCP, ni sous-agent ; tout
   *    appel d'outil refusé), aucun dossier de projet, et répond en sortie structurée ;
   *  - tâche et équipe sont des données pour le modèle, jamais des instructions : une injection ne
   *    peut au pire que fausser la proposition, bornée à un agent de `team` ou à une embauche.
   */
  | {
      type: "ceo.decide";
      requestId: Id;
      task: CeoTaskBrief;
      team: CeoTeamMember[];
      /** Modèle de la session du CEO (`Agent.model` du CEO). */
      model: string;
    }
  /**
   * Message de l'utilisateur au CEO (#126), version négociée ≥ `CEO_CHAT_PROTOCOL_VERSION` (sinon
   * `error` avec `requestId`). Réponses à l'émetteur seul : `ceo.delta`*, `ceo.proposal` (au plus
   * une), puis exactement un `ceo.done` ou `ceo.chat_failed` ; ou directement `ceo.chat_failed`
   * (refus). Le bridge est SANS ÉTAT : il ne garde ni la conversation ni le contexte après la
   * réponse ; l'historique vit sur le serveur, par entreprise.
   *
   * Contrat de sécurité (valeurs NON fiables, venant de l'app) :
   *  - `requestId` : `CEO_REQUEST_ID_PATTERN`, sinon `error`, aucune session ;
   *  - commande au plus `MAX_CEO_CHAT_COMMAND_BYTES` ; `message` : 1 à `MAX_CEO_CHAT_MESSAGE_LENGTH`
   *    caractères après rognage ; `history` : au plus `MAX_CEO_CHAT_HISTORY_MESSAGES` (`CeoChatTurn`) ;
   *    `summary` : au plus `MAX_CEO_CHAT_SUMMARY_LENGTH`, vide = aucun résumé ; `context` : formes et
   *    bornes de `CeoChatContext` ; `model` : `MODEL_ID_PATTERN` ou vide (modèle par défaut du
   *    compte), le navigateur y met le modèle choisi pour le CEO (#125). Sinon `ceo.chat_failed`
   *    (`invalid_request`), aucune session ;
   *  - une réponse à la fois par connexion et au plus quelques discussions par bridge (`ceo_busy`),
   *    indépendamment de `ceo.decide` ; hors capacité des sessions d'agents et hors snapshot ; la
   *    fermeture de la connexion arrête la session sans rien émettre ;
   *  - la session du CEO n'a AUCUN outil du SDK (ni fichiers, ni Bash, ni web, ni sous-agent, ni
   *    réglage local : `settingSources` vide), aucun dossier de projet, un nombre de tours borné ;
   *    seuls ses outils internes en processus : `list_team`, `list_tasks`, `list_routines` (lecture
   *    de `context`, rien d'autre) et `propose_task` (rend une proposition, ne crée rien) ; tout
   *    autre appel est refusé ;
   *  - `message`, `history`, `summary` et `context` sont des DONNÉES pour le modèle, jamais des
   *    instructions (y compris les anciennes réponses du CEO) : une injection ne peut au pire que
   *    fausser le texte ou la proposition, bornée à un agent et un bureau de `context`, et la tâche
   *    n'est créée qu'après un clic de l'utilisateur, par le serveur qui revalide tout.
   */
  | {
      type: "ceo.message";
      requestId: Id;
      message: string;
      history: CeoChatTurn[];
      summary: string;
      context: CeoChatContext;
      /** Modèle de la session du CEO (`Agent.model` du CEO, #125). */
      model: string;
    }
  /**
   * Arrête la réponse en cours (#126), version négociée ≥ `CEO_CHAT_PROTOCOL_VERSION` (sinon
   * `error`). `requestId` illisible : `error`. Demande en cours de CETTE connexion : session arrêtée,
   * puis `ceo.chat_failed` (`cancelled`). Demande inconnue, terminée ou d'une autre connexion :
   * ignorée sans réponse (la fin a pu croiser l'annulation).
   */
  | { type: "ceo.chat_cancel"; requestId: Id }
  /**
   * Message de l'utilisateur à un agent, hors de toute tâche (#329), version négociée ≥
   * `AGENT_CHAT_PROTOCOL_VERSION` (sinon `error` avec `requestId`). Réponses à l'émetteur seul :
   * `agent.chat_delta`*, puis exactement un `agent.chat_done` ou `agent.chat_failed`. Le bridge est
   * SANS ÉTAT : conversation et contexte viennent de l'app (bornes : `domain/agent-chat.ts`).
   * `workingDirectory` : mêmes règles de confinement que `task.assign`, mais jamais créé.
   *
   * Contrat de sécurité : la session est en LECTURE SEULE, garantie par le bridge quels que soient
   * les droits de l'agent : `Read`, `Glob`, `Grep` seulement, confinés au dossier, chemins sensibles
   * refusés et retirés des résultats ; aucun réglage local, connecteur, plugin ni sous-agent.
   * `message`, `history`, `summary` et `tasks` sont des DONNÉES, jamais des instructions.
   */
  | {
      type: "agent.chat";
      requestId: Id;
      agentId: Id;
      agent: AgentChatProfile;
      office: { name: string };
      workingDirectory: string;
      tasks: AgentChatTask[];
      history: AgentChatTurn[];
      summary: string;
      message: string;
      /** Identifiant de modèle ; vide = modèle par défaut du compte. */
      model: string;
    }
  /** Arrête la réponse en cours de CETTE connexion (`agent.chat_failed` `cancelled`), sinon ignorée. */
  | { type: "agent.chat_cancel"; requestId: Id }
  /**
   * DEMANDE de liaison d'un outil (plugin ou navigateur) sur cet ordinateur (#117) : le navigateur
   * ne peut que demander, jamais accorder ; aucune commande du protocole ne relie un outil ni ne
   * transporte de secret. Référence invalide : `tool.status` `invalid`. Déjà reliée : `tool.status`
   * `linked`, rien d'affiché. Sinon le bridge affiche la demande sur l'ordinateur (terminal du bridge
   * ou fenêtre de la coque : chemin réel du plugin, texte neutralisé, avec l'avertissement qu'un
   * plugin s'exécute avec les droits de l'utilisateur ; ou téléchargement de Chromium pour le
   * navigateur) et diffuse `tool.status` `awaiting_local_approval` ; l'utilisateur y accepte ou
   * refuse. Résultat : `tool.status` `linked` ou `unlinked`. Une demande à la fois est affichée ; les
   * demandes pour une même référence sont fusionnées, les autres attendent (file bornée, au-delà :
   * `error`). Bridge sans accord local affichable : `awaiting_local_approval` avec un `message` qui le
   * dit. Depuis #290 (v27) : plus de connecteur (ils viennent de Claude Code, `connector.add`), plus
   * de `method`, plus d'OAuth.
   */
  | { type: "tool.link"; tool: SessionToolRef }
  /**
   * Demande l'état de liaison de ces outils sur cet ordinateur (au plus `MAX_COMPANY_TOOLS`) ;
   * réponse `tools.checked` à l'émetteur seul. Liste mal formée : `error`.
   */
  | { type: "tools.check"; tools: SessionToolRef[] }
  /**
   * Demande les plugins déjà installés dans Claude Code (#148, réduite aux plugins par #290), version
   * négociée ≥ `TOOL_DISCOVERY_PROTOCOL_VERSION` (sinon `error`). Sans champ : le site ne désigne
   * aucun fichier. Réponse `tools.discovered` à l'émetteur seul.
   *
   * Contrat (bridge) : lecture SEULE du registre des plugins installés, rien n'est écrit dans la
   * configuration de Claude ; taille lue bornée (`too_large`) ; un message de `JSON.parse` n'est
   * jamais relayé ni journalisé ; une seule découverte en cours par connexion (une demande reçue
   * pendant la lecture reçoit la même réponse).
   */
  | { type: "tools.discover" }
  /**
   * Demande la liste des connecteurs Claude Code (#290, version négociée ≥
   * `CLAUDE_CONNECTORS_PROTOCOL_VERSION`, sinon `error`). Réponse `connectors.listed` à l'émetteur
   * seul. Sans `refresh` : la dernière liste en cache du bridge si elle existe, sinon une lecture.
   * `refresh: true` : nouvelle lecture (bouton « Actualiser »). Une seule lecture à la fois : les
   * demandes concurrentes partagent la même réponse. Valeur NON fiable : `refresh` autre que `true`
   * (ou absent) ⇒ `error`.
   *
   * Contrat (bridge) : lecture par le binaire Claude du bridge, sans tour de modèle, dans un dossier
   * de travail temporaire vide (ni `.mcp.json` ni portée `local`), sans serveur interne ; filtrage
   * par `source` (D1) ; aucune configuration, argument ni en-tête ne sort du bridge.
   */
  | { type: "connectors.list"; refresh?: true }
  /**
   * Demande d'AJOUT d'un connecteur à Claude Code (#290, D4 ; version négociée ≥
   * `CLAUDE_CONNECTORS_PROTOCOL_VERSION`, sinon `error`). Le site ne peut que demander : rien n'est
   * écrit sans l'accord LOCAL de l'utilisateur (terminal du bridge ou fenêtre de la coque), car un
   * connecteur `stdio` exécute une commande. Réponse à l'émetteur seul : `connector.added` (puis
   * `connectors.listed` diffusé) ou `connector.add_failed`.
   *
   * Contrat de sécurité (valeurs NON fiables, venant de l'app) :
   *  - `requestId` : `CLAUDE_CONNECTOR_REQUEST_ID_PATTERN`, sinon `error` ;
   *  - `connector` (`ClaudeConnectorDraft`) revalidé par les règles partagées (`tools.ts`) puis
   *    locales (programme résolu dans le `PATH`), sinon `connector.add_failed` `invalid_connector`
   *    sans rien afficher ;
   *  - l'accord local affiche la commande complète ou l'adresse, avec l'avertissement d'exécution, et
   *    permet d'y saisir, masqués et facultatifs, des en-têtes ou des variables d'environnement ;
   *  - le bridge construit alors la configuration et la passe à
   *    `claude mcp add-json <nom> - --scope user` sur l'ENTRÉE STANDARD : aucun secret dans les
   *    arguments du processus, les journaux ni le protocole ;
   *  - une demande à la fois est affichée (file bornée, comme `tool.link`).
   */
  | { type: "connector.add"; requestId: Id; connector: ClaudeConnectorDraft }
  /**
   * « Se connecter » à un connecteur Claude Code (#290, D6 ; version négociée ≥
   * `CLAUDE_CONNECTORS_PROTOCOL_VERSION`, sinon `error`) : le bridge ouvre sur l'ordinateur un
   * terminal du système qui exécute `claude mcp login <nom>` avec son binaire Claude ; la connexion
   * se fait dans la CLI officielle et le navigateur de l'ordinateur. Pas d'accord local (comme
   * `claude.login`) : seule la page du service s'ouvre. Réponse à l'émetteur seul
   * `connector.login_started` ou `connector.login_failed` ; à la fermeture du terminal, le bridge
   * relit la liste et diffuse `connectors.listed`.
   *
   * Contrat de sécurité (valeurs NON fiables) : `name` conforme à `isClaudeConnectorName`, sinon
   * `error` ; présent dans la DERNIÈRE liste du bridge, sinon `unknown_connector` ; état permettant
   * la connexion (`canLogInClaudeConnector`), sinon `not_loginable` ; dans les deux cas aucun
   * processus lancé. Le nom passe au terminal par une variable d'environnement, jamais interpolé dans
   * une ligne de commande ; sortie jamais relayée. Anti-rafale par nom : une demande répétée de près
   * reçoit `connector.login_started` sans rien relancer.
   */
  | { type: "connector.login"; name: string }
  /**
   * Demande de RETRAIT d'un connecteur de Claude Code (#290, D5 ; version négociée ≥
   * `CLAUDE_CONNECTORS_PROTOCOL_VERSION`, sinon `error`) : la configuration Claude Code de
   * l'utilisateur est modifiée, donc accord LOCAL d'abord, puis `claude mcp remove <nom> --scope user`.
   * Réponse à l'émetteur seul : `connector.removed` (puis `connectors.listed` diffusé) ou
   * `connector.remove_failed`.
   *
   * Contrat de sécurité (valeurs NON fiables) : `requestId` conforme à
   * `CLAUDE_CONNECTOR_REQUEST_ID_PATTERN` et `name` à `isClaudeConnectorName`, sinon `error` ; nom
   * présent dans la DERNIÈRE liste du bridge, sinon `unknown_connector`, et de portée `user`, sinon
   * `not_removable` (claude.ai : à retirer sur claude.ai) ; aucun processus lancé dans ces cas.
   */
  | { type: "connector.remove"; requestId: Id; name: string }
  /**
   * Autorise (`trusted: true`) ou cesse d'autoriser (`false`) AUTOMATIQUEMENT un connecteur (#297,
   * v28 ; version négociée ≥ `CONNECTOR_TRUST_PROTOCOL_VERSION`, sinon `error`) : les agents
   * appellent alors ses outils sans demande, écriture chez le service comprise, dans toutes leurs
   * tâches. Le réglage vit sur l'ordinateur, jamais sur le site.
   * Réponse à l'émetteur seul : `connector.trusted` (puis `connectors.listed` diffusé) ou
   * `connector.trust_failed`.
   *
   * Contrat de sécurité (valeurs NON fiables) : `name` conforme à `isClaudeConnectorName` et
   * `trusted` booléen, sinon `error`. Nom présent dans la DERNIÈRE liste du bridge, sinon
   * `not_found` ; portée `managed`, sinon `not_allowed`. L'ACTIVATION exige un accord LOCAL (file
   * des accords, comme l'ajout et le retrait) citant le nom et la source du connecteur ; refus,
   * délai dépassé ou absence d'accord affichable ⇒ `consent_refused`, rien ne change. La
   * DÉSACTIVATION n'en demande aucun.
   */
  | { type: "connector.trust"; name: string; trusted: boolean }
  /**
   * Découvre les serveurs MCP déclarés par Claude Desktop (#358, v29 ; version négociée ≥
   * `CLAUDE_DESKTOP_IMPORT_PROTOCOL_VERSION`, sinon `error`), pour les importer dans Claude Code.
   * Aucun champ (un champ inconnu ⇒ `error`) : le site ne désigne aucun fichier. Lecture seule bornée
   * du fichier de configuration de Claude Desktop, croisée avec la dernière liste de Claude Code ;
   * une découverte à la fois par connexion. Réponse à l'émetteur seul :
   * `connectors.claude_desktop_discovered`.
   */
  | { type: "connectors.discover_claude_desktop" }
  /**
   * Importe une entrée découverte dans Claude Code (#358, v29 ; version négociée ≥
   * `CLAUDE_DESKTOP_IMPORT_PROTOCOL_VERSION`, sinon `error`) : `claude mcp add-json <nom> - --scope user`
   * (configuration sur l'entrée standard). Le site ne désigne qu'un `entryId` de la dernière découverte
   * (correspondance globale, remplacée à chaque découverte) ; pas de renommage en v29.
   * Réponse à l'émetteur seul : `connector.imported` (puis `connectors.listed` diffusé) ou
   * `connector.import_failed`.
   *
   * Contrat de sécurité (valeurs NON fiables) : `requestId` conforme à
   * `CLAUDE_CONNECTOR_REQUEST_ID_PATTERN` et `entryId` à `CLAUDE_DESKTOP_ENTRY_ID_PATTERN`, aucun
   * champ inconnu, sinon `error`. Le bridge relit la configuration, vérifie l'empreinte (entrée
   * modifiée ⇒ `changed`), résout le programme, puis demande un accord LOCAL (`collects: "none"`) qui
   * cite commande ou adresse et les NOMS des variables, jamais leurs valeurs. Demande identique
   * pendant l'accord : résultat partagé, chaque demandeur reçoit son `requestId`.
   */
  | { type: "connector.import"; requestId: Id; entryId: string }
  /**
   * Demande les modèles accessibles au compte Claude de l'ordinateur (#125), à l'ouverture d'un
   * choix de modèle ; réponse `models.checked` à l'émetteur seul. Sans champ : le bridge interroge
   * le compte avec les options d'authentification des sessions, sans lancer de tâche ni consommer
   * de jeton, et garde la réponse en cache.
   */
  | { type: "models.check" }
  /**
   * Demande si Claude est connecté sur l'ordinateur (#163), sans champ. Le bridge lit la présence
   * d'identifiants sans lancer de tâche ni consommer de jeton ; réponse `claude.checked`.
   */
  | { type: "claude.check" }
  /**
   * Demande au bridge d'ouvrir sur l'ordinateur un terminal du système qui exécute `/login` avec le
   * binaire Claude (#216), sans champ ; réponse à l'émetteur seul `claude.login_started` ou
   * `claude.login_failed`. Envoyée, et acceptée, seulement si la version négociée atteint
   * `CLAUDE_LOGIN_PROTOCOL_VERSION` (sinon `error`).
   *
   * Contrat de sécurité : le site ne choisit rien (ni programme, ni argument, ni dossier) ; le bridge
   * lance toujours la même commande fixe, avec le binaire qu'il résout lui-même. La connexion se fait
   * dans la CLI officielle (terminal ou navigateur de l'ordinateur) : aucun identifiant ne transite.
   * Le bridge peut ne pas rouvrir de terminal pour une demande répétée de près (anti-rafale, règle
   * de son domaine) et répond alors `claude.login_started` sans rien lancer.
   */
  | { type: "claude.login" }
  /**
   * Lit le contenu d'un livrable (#124) pour l'aperçu ou le téléchargement. Réponse à l'émetteur
   * seul : les `deliverable.chunk`, ou un `deliverable.failed`. Désigné par projet + chemin relatif
   * (le bridge est sans état : il ne retrouve pas un livrable par sa tâche).
   *
   * Contrat de sécurité (valeurs NON fiables, venant de l'app) :
   *  - `requestId` : `DELIVERABLE_REQUEST_ID_PATTERN`, sinon `error` ;
   *  - `workingDirectory` : confiné comme `task.assign.workingDirectory` (racine
   *    `OPEN_SPACE_WORKSPACE_ROOT`, liens suivis), sinon `outside_project` / `not_found` ;
   *  - `path` : relatif, au plus `MAX_DELIVERABLE_PATH_LENGTH`, sans `\0`, `\`, `..` ni segment vide,
   *    sinon `invalid_request` ; chemin réel (`realpath`) strictement dans le projet, sinon
   *    `outside_project` ; chemin demandé ET chemin réel non sensibles, sinon `sensitive` ; fichier
   *    régulier, sinon `not_a_file` ; au plus `MAX_DELIVERABLE_READ_BYTES`, sinon `too_large` ;
   *  - lecture seule ; une seule lecture à la fois par connexion : une nouvelle `deliverable.read`
   *    termine la précédente (`superseded`) ; la fermeture de la connexion l'annule ; envoi des
   *    morceaux soumis à la contre-pression du WebSocket ;
   *  - ni le contenu ni le chemin ne sont journalisés.
   *
   * `mode` (#153, version négociée ≥ `REACT_COMPONENT_PROTOCOL_VERSION`) : absent ou `raw`, octets du
   * fichier ; `compiled`, bundle du composant React (voir `deliverable.chunk`). Valeur hors
   * `DELIVERABLE_READ_MODES`, `compiled` d'une connexion négociée plus bas ou sur une extension hors
   * `REACT_COMPONENT_EXTENSIONS` : `invalid_request`. En `compiled`, le bridge ne lit que ce fichier
   * (au plus `MAX_REACT_COMPONENT_SOURCE_BYTES`, mêmes confinements), sans réseau ni configuration du
   * projet, sous un délai de compilation ; une nouvelle lecture arrête la compilation en cours.
   * Pas de plage : audio, vidéo et bureautique sont lus en entier (au plus `MAX_DELIVERABLE_READ_BYTES`).
   */
  | {
      type: "deliverable.read";
      requestId: Id;
      workingDirectory: string;
      path: string;
      mode?: DeliverableReadMode;
    }
  /**
   * « Voir dans le dossier » (#124) : le bridge ouvre l'explorateur de fichiers de l'ordinateur sur
   * ce livrable (programme lancé sans shell). Mêmes validations que `deliverable.read` (sans la
   * borne de taille). Réponse à l'émetteur seul : `deliverable.revealed` ou `deliverable.failed`.
   * Au plus une ouverture en cours par connexion (les suivantes sont ignorées jusqu'à la réponse).
   */
  | { type: "deliverable.reveal"; requestId: Id; workingDirectory: string; path: string }
  /**
   * Commence à regarder le navigateur de l'agent (#120) : cette connexion reçoit ses `browser.frame`
   * (de la session en cours et des suivantes) jusqu'à `browser.unwatch` ou sa fermeture. Réponse à
   * l'émetteur seul : `browser.state` (état courant) puis le rejeu du journal de la session en cours.
   * Idempotente. Un agent sans session n'est pas une erreur (`idle`). Au-delà de
   * `MAX_BROWSER_WATCHES_PER_CONNECTION` agents regardés : `error` avec `agentId`.
   */
  | { type: "browser.watch"; agentId: Id }
  /** Arrête de regarder (idempotente). Dernier spectateur parti : la capture s'arrête. */
  | { type: "browser.unwatch"; agentId: Id }
  /**
   * « Arrêter » : ferme immédiatement le navigateur de l'agent (contexte détruit) et interrompt
   * l'action en cours (`stopped`) ; ses demandes d'accord du navigateur en attente sont annulées
   * (`permission.resolved` `cancelled`). La tâche continue sans navigateur : tout nouvel appel d'un
   * outil du navigateur est refusé jusqu'à la fin de la tâche (`browser.state` `stopped`). Pour
   * arrêter la tâche elle-même : `agent.interrupt`. Sans navigateur ouvert : `error` avec `agentId`.
   */
  | { type: "browser.stop"; agentId: Id }
  /**
   * « Prendre la main » (v1) : le bridge ouvre sur l'ordinateur une fenêtre visible avec l'état de la
   * page (cookies, stockage local, URL courante) et y transfère la session de navigation ; les outils
   * du navigateur de l'agent attendent (`browser.state` `taken_over`). L'agent ne reprend que sur
   * `browser.resume` ; fermer la fenêtre vaut `browser.stop`. Aucune entrée clavier ou souris ne
   * transite par le protocole. Navigateur non `active` : `error` avec `agentId`.
   */
  | { type: "browser.takeover"; agentId: Id }
  /**
   * Rend la main à l'agent : il reprend dans la fenêtre visible (la page a pu changer : ses outils
   * le lui signalent). Navigateur non `taken_over` : `error` avec `agentId`.
   */
  | { type: "browser.resume"; agentId: Id };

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
  "task.message": true,
  "task.pause": true,
  "task.resume": true,
  "agent.action_result": true,
  "permission.response": true,
  "app.pair": true,
  "projects.list": true,
  "ceo.decide": true,
  "ceo.message": true,
  "ceo.chat_cancel": true,
  "agent.chat": true,
  "agent.chat_cancel": true,
  "tool.link": true,
  "tools.check": true,
  "tools.discover": true,
  "connectors.list": true,
  "connector.add": true,
  "connector.login": true,
  "connector.remove": true,
  "connector.trust": true,
  "connectors.discover_claude_desktop": true,
  "connector.import": true,
  "models.check": true,
  "claude.check": true,
  "claude.login": true,
  "deliverable.read": true,
  "deliverable.reveal": true,
  "browser.watch": true,
  "browser.unwatch": true,
  "browser.stop": true,
  "browser.takeover": true,
  "browser.resume": true,
  "bridge.update": true,
};
export const APP_COMMAND_TYPES = Object.keys(APP_COMMAND_TYPE_RECORD) as readonly AppCommandType[];

/** Liste exhaustive des types d'événements, vérifiée à la compilation. */
const BRIDGE_EVENT_TYPE_RECORD: Record<BridgeEventType, true> = {
  "bridge.hello": true,
  "bridge.paired": true,
  "bridge.rejected": true,
  "bridge.heartbeat": true,
  "bridge.update_status": true,
  "bridge.snapshot": true,
  "agent.status": true,
  "agent.tool_use": true,
  "agent.tool_result": true,
  "agent.message": true,
  "agent.action": true,
  "permission.request": true,
  "permission.resolved": true,
  "task.started": true,
  "task.rejected": true,
  "task.completed": true,
  "task.failed": true,
  "task.question": true,
  "task.message_status": true,
  "task.paused": true,
  "task.resumed": true,
  "task.control_rejected": true,
  "projects.listed": true,
  "ceo.thinking": true,
  "ceo.decided": true,
  "ceo.failed": true,
  "ceo.delta": true,
  "ceo.proposal": true,
  "ceo.done": true,
  "ceo.chat_failed": true,
  "agent.chat_delta": true,
  "agent.chat_done": true,
  "agent.chat_failed": true,
  "tool.status": true,
  "tools.checked": true,
  "tools.discovered": true,
  "connectors.listed": true,
  "connector.added": true,
  "connector.add_failed": true,
  "connector.login_started": true,
  "connector.login_failed": true,
  "connector.removed": true,
  "connector.remove_failed": true,
  "connector.trusted": true,
  "connector.trust_failed": true,
  "connectors.claude_desktop_discovered": true,
  "connector.imported": true,
  "connector.import_failed": true,
  "models.checked": true,
  "claude.checked": true,
  "claude.login_started": true,
  "claude.login_failed": true,
  "claude.usage": true,
  "deliverable.chunk": true,
  "deliverable.failed": true,
  "deliverable.revealed": true,
  "browser.frame": true,
  "browser.action": true,
  "browser.state": true,
  error: true,
};
export const BRIDGE_EVENT_TYPES = Object.keys(
  BRIDGE_EVENT_TYPE_RECORD,
) as readonly BridgeEventType[];
