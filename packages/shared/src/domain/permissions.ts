/**
 * Shared kernel — contexte « Permissions » : sort d'un appel d'outil et cycle de vie d'une demande
 * de permission (voir docs/architecture.md). Contient aussi la règle « outil interdit » (#69) en
 * fonctions pures, sans dépendance, pour que le bridge et le site l'appliquent à l'identique, ainsi
 * que le vocabulaire des niveaux par connecteur (#207).
 */
import {
  CREATE_TASK_TOOL,
  CREATE_WORKFLOW_TOOL,
  LIST_TEAM_TOOL,
  LIST_WORKFLOWS_TOOL,
  ORGANISATION_MCP_SERVER_NAME,
  START_WORKFLOW_TOOL,
  organisationTools,
} from "./agent-actions";
import { SKILL_TOOL_NAME, skillNameOfToolInput } from "./skills";
import { MAX_COMPANY_TOOLS, MAX_TOOL_ID_LENGTH, TOOL_ID_PATTERN } from "./tools";

/**
 * Politique d'approbation des outils d'un agent (validation par le manager, #4). À ne pas
 * confondre avec le `permissionMode` du SDK Claude Agent, que le bridge fixe toujours à `default`.
 *  - `ask_always` : seuls les `allowedTools` de l'agent sont exécutés sans demande ; tout autre
 *    outil PERMIS fait l'objet d'une `permission.request` à l'utilisateur.
 *  - `auto_read_only` : comme `ask_always`, mais les outils en lecture seule (`READ_ONLY_TOOLS`)
 *    sont aussi exécutés sans demande, même s'ils ne figurent pas dans `allowedTools`.
 * Dans les deux cas, le confinement des outils fichiers au dossier de travail reste un refus
 * définitif : un accès hors du dossier n'est jamais soumis à l'utilisateur. La politique ne rend
 * jamais un outil permis : avec `requestableTools` (#69), un outil intégré hors des outils permis
 * est refusé sans demande (voir `AgentSessionConfig`). Deux règles ne dépendent pas de la politique
 * (#207) : les outils de `SILENT_OPERATING_TOOLS` passent toujours sans demande, et, dès
 * que l'agent porte des niveaux par connecteur (`connectorLevels`), les outils d'un connecteur
 * suivent son niveau (`ConnectorLevel`), quelle que soit la politique.
 */
export type ToolApprovalPolicy = "ask_always" | "auto_read_only";

/**
 * Capacité d'agent (#13, #69) : famille d'actions cochée sur le profil d'un agent (« Lire »,
 * « Modifier des fichiers », « Chercher sur le web », « Lancer des commandes »). À ne pas confondre
 * avec la capacité du bridge (`maxConcurrentAgents`, contexte Sessions). Une capacité cochée rend
 * ses outils PERMIS (exécutés sans demande s'ils sont auto-approuvés, sinon demandés à
 * l'utilisateur) ; une capacité non cochée les interdit (« Jamais » : refus du bridge sans demande).
 */
export type AgentCapability = "read" | "edit" | "web" | "commands";

/** Liste ordonnée des capacités d'agent (ordre d'affichage du profil). */
export const AGENT_CAPABILITIES = [
  "read",
  "edit",
  "web",
  "commands",
] as const satisfies readonly AgentCapability[];

/**
 * Règle « capacité → outils » (#69) : outils intégrés du SDK Claude Agent couverts par chaque
 * capacité, noms actuels et anciens noms encore acceptés par le moteur (`LS`, `MultiEdit`,
 * `BashOutput`, `KillShell`). Familles disjointes : décocher une capacité retire tous ses outils.
 * Le web en dérive `allowedTools` / `requestableTools` d'un agent ; le bridge n'interprète jamais
 * les capacités, il applique la liste reçue.
 *
 * Fermé par défaut : un outil intégré absent de toute capacité (`Agent`, `Skill`, `CronCreate`,
 * `RemoteTrigger`, un outil apparu dans une version future du SDK…) n'est jamais permis par une
 * capacité. Les outils MCP (`mcp__…` : connecteurs, plugins, navigateur, outils internes du bridge)
 * n'appartiennent à aucune capacité : ils sont gouvernés par `task.assign.tools` (#117, #120).
 *  - `commands` : `Monitor` lance une commande (ou ouvre une WebSocket) en tâche de fond,
 *    `TaskStop` arrête une tâche de fond, `PowerShell` est le shell de Windows.
 */
export const CAPABILITY_TOOLS = {
  read: ["Read", "Glob", "Grep", "LS"],
  edit: ["Edit", "Write", "MultiEdit", "NotebookEdit"],
  web: ["WebFetch", "WebSearch"],
  commands: ["Bash", "PowerShell", "Monitor", "TaskStop", "BashOutput", "KillShell"],
} as const satisfies Readonly<Record<AgentCapability, readonly string[]>>;

/**
 * Outils en lecture seule auto-approuvés par la politique `auto_read_only` (lecture locale,
 * confinée au dossier de travail) : les outils de la capacité `read`. `WebFetch` / `WebSearch` n'en
 * font volontairement pas partie : une requête réseau peut faire fuiter des données.
 */
export const READ_ONLY_TOOLS: readonly string[] = CAPABILITY_TOOLS.read;

/**
 * Forme d'un nom d'outil accepté dans `allowedTools` : un nom d'outil du SDK seulement (`Read`,
 * `Bash`, `mcp__serveur__outil`), jamais une règle (`Bash(*)`), une liste séparée par des virgules
 * ni une valeur commençant par `-` (jamais d'option de CLI). Les tirets sont permis ensuite : le nom
 * d'un serveur MCP en contient souvent (`mcp__my-server__search`). Règle commune : le web la vérifie à la création d'un agent
 * (contexte Organisation), le bridge à la réception de `task.assign`. Sans drapeau `g` / `y` :
 * `test` est sans état.
 */
export const TOOL_NAME_PATTERN = /^[A-Za-z0-9_][A-Za-z0-9_-]*$/;

/**
 * Bornes de `requestableTools` (#69) : au plus `MAX_REQUESTABLE_TOOLS` noms (comme les
 * `allowedTools` d'un agent côté web), chacun conforme à `TOOL_NAME_PATTERN`, d'au plus
 * `MAX_AGENT_TOOL_NAME_LENGTH` caractères, sans doublon. Le web les respecte, le bridge les
 * vérifie à la réception de `task.assign` (liste hors bornes : `error` avec `taskId`, aucune
 * session).
 */
export const MAX_REQUESTABLE_TOOLS = 64;
export const MAX_AGENT_TOOL_NAME_LENGTH = 128;

/**
 * Message renvoyé à l'agent quand il appelle un outil interdit (#69) : par le bridge (refus
 * immédiat, sans `permission.request`), et par le site s'il reçoit malgré tout une demande pour un
 * outil interdit (bridge ≤ v17 : refus automatique par `permission.response`). Même texte des deux
 * côtés ; sans nom d'outil (constante, pas de gabarit).
 */
export const FORBIDDEN_TOOL_MESSAGE: string =
  "Cet outil n'est pas permis à cet agent : la capacité correspondante ne lui a pas été accordée. Ne le redemande pas ; poursuis sans lui, ou termine en expliquant ce qui te manque.";

/**
 * Préfixe des outils MCP (`mcp__serveur__outil` : connecteurs, plugins, navigateur piloté, outils
 * internes du bridge). Gouvernés par `task.assign.tools`, jamais par les capacités : un outil MCP
 * n'est jamais un outil interdit (#69).
 */
export const MCP_TOOL_PREFIX = "mcp__";

/**
 * Outils de fonctionnement (#69) : sans effet hors de la session, ils ne relèvent d'aucune capacité
 * d'agent et ne sont jamais interdits (`ToolSearch` charge les outils différés des connecteurs,
 * `TodoWrite` tient la liste de tâches, les ressources MCP et `Skill` n'existent qu'avec un
 * connecteur ou un plugin chargé). Le bridge les présente au modèle via `operatingTools`. Le
 * confinement et le refus des outils interdits ne les concernent pas (jamais interdits). Seuls
 * ceux de `SILENT_OPERATING_TOOLS` sont exécutés sans demande (#207) : `Skill` est demandé.
 */
export const OPERATING_TOOLS = [
  "ToolSearch",
  "TodoWrite",
  "ListMcpResourcesTool",
  "ReadMcpResourceTool",
  "Skill",
] as const satisfies readonly string[];

/** L'outil est-il un outil de fonctionnement (#69), donc jamais interdit ? */
export function isOperatingTool(toolName: string): boolean {
  return (OPERATING_TOOLS as readonly string[]).includes(toolName);
}

/**
 * Outils de fonctionnement exécutés toujours sans demande (#207), quels que soient `allowedTools`,
 * `toolApproval` et les niveaux par connecteur : ils ne font que préparer le travail, l'appel
 * d'outil qui en découle reste gardé normalement (`ReadMcpResourceTool` visant un connecteur
 * « Jamais » est refusé par le bridge). `Skill` n'en fait pas partie : charger une skill peut
 * exécuter des commandes, sans garantie que la garde du bridge voie chacune d'elles ; il reste
 * permis (jamais interdit) mais chaque appel est soumis à l'utilisateur, sauf pour une skill de
 * l'espace de travail que l'agent a réglée sur `auto` (`SkillLevel`, #209, v22).
 */
export const SILENT_OPERATING_TOOLS = [
  "ToolSearch",
  "TodoWrite",
  "ListMcpResourcesTool",
  "ReadMcpResourceTool",
] as const satisfies readonly (typeof OPERATING_TOOLS)[number][];

/** L'outil est-il un outil de fonctionnement exécuté sans demande (#207) ? */
export function isSilentOperatingTool(toolName: string): boolean {
  return (SILENT_OPERATING_TOOLS as readonly string[]).includes(toolName);
}

/**
 * Outils d'organisation exécutés toujours sans demande (#212, décision de l'utilisateur), noms
 * complets du serveur `ORGANISATION_MCP_SERVER_NAME` : quels que soient `toolApproval`,
 * `allowedTools`, `requestableTools`, les niveaux de connecteur et de skill. Aucun réglage sur la
 * fiche de l'agent, aucune cible « Toujours autoriser » (`alwaysAllowTargetOf` rend `undefined`).
 * Outils MCP : jamais interdits. La garde du bridge ne les laisse passer que si la session a reçu le
 * contexte d'organisation (`task.assign.organisation`), seul cas où le serveur est chargé, et ceux
 * des workflows (#213) seulement si ce contexte porte `workflows` (`silentOrganisationTools`).
 */
export const SILENT_ORGANISATION_TOOLS = [
  `${MCP_TOOL_PREFIX}${ORGANISATION_MCP_SERVER_NAME}__${LIST_TEAM_TOOL}`,
  `${MCP_TOOL_PREFIX}${ORGANISATION_MCP_SERVER_NAME}__${CREATE_TASK_TOOL}`,
  `${MCP_TOOL_PREFIX}${ORGANISATION_MCP_SERVER_NAME}__${LIST_WORKFLOWS_TOOL}`,
  `${MCP_TOOL_PREFIX}${ORGANISATION_MCP_SERVER_NAME}__${CREATE_WORKFLOW_TOOL}`,
  `${MCP_TOOL_PREFIX}${ORGANISATION_MCP_SERVER_NAME}__${START_WORKFLOW_TOOL}`,
] as const;

/** L'outil est-il un outil d'organisation exécuté sans demande (#212, #213) ? Égalité exacte. */
export function isSilentOrganisationTool(toolName: string): boolean {
  return (SILENT_ORGANISATION_TOOLS as readonly string[]).includes(toolName);
}

/**
 * Noms complets des outils d'organisation d'une session (#213) : à autoriser (`allowedTools`) et à
 * laisser passer sans demande par la garde. Ceux des workflows seulement si le contexte porte
 * `organisation.workflows`.
 */
export function silentOrganisationTools(context: { readonly workflows: boolean }): string[] {
  return organisationTools(context).map(
    (tool) => `${MCP_TOOL_PREFIX}${ORGANISATION_MCP_SERVER_NAME}__${tool}`,
  );
}

/** Outils de fonctionnement présentés au modèle selon ce que la session charge (#69). */
export function operatingTools(loaded: {
  readonly connector: boolean;
  readonly plugin: boolean;
}): string[] {
  return [
    "ToolSearch",
    "TodoWrite",
    ...(loaded.connector ? ["ListMcpResourcesTool", "ReadMcpResourceTool"] : []),
    ...(loaded.plugin ? ["Skill"] : []),
  ];
}

/** Outils exécutés sans demande : `allowedTools`, plus la lecture seule en `auto_read_only`. */
export function autoApprovedTools(
  allowedTools: readonly string[],
  toolApproval: ToolApprovalPolicy,
): string[] {
  return [
    ...new Set([...allowedTools, ...(toolApproval === "auto_read_only" ? READ_ONLY_TOOLS : [])]),
  ];
}

/**
 * Outils intégrés PERMIS à un agent dont la liste `requestableTools` est présente (#69) : ses
 * outils auto-approuvés et ceux qu'il peut demander. Tout autre outil intégré est interdit.
 */
export function permittedTools(
  allowedTools: readonly string[],
  requestableTools: readonly string[],
  toolApproval: ToolApprovalPolicy,
): string[] {
  return [...new Set([...autoApprovedTools(allowedTools, toolApproval), ...requestableTools])];
}

/** Règles d'outils d'un agent, telles que reçues par le bridge (`AgentSessionConfig`) ou portées par l'agent côté web. */
export interface ToolPermissions {
  readonly allowedTools: readonly string[];
  /** Absente (agent d'avant la v18) : rien n'est interdit, ancien comportement. */
  readonly requestableTools?: readonly string[] | undefined;
  readonly toolApproval: ToolApprovalPolicy;
}

/**
 * Règle « outil interdit » (#69), unique pour le bridge et le site : vrai si `requestableTools` est
 * présente, que l'outil est un outil intégré (ni MCP, ni de fonctionnement) et qu'il n'est pas
 * permis (`permittedTools`).
 */
export function isForbiddenTool(toolName: string, policy: ToolPermissions): boolean {
  if (policy.requestableTools === undefined) return false;
  if (toolName.startsWith(MCP_TOOL_PREFIX)) return false;
  if (isOperatingTool(toolName)) return false;
  return !permittedTools(
    policy.allowedTools,
    policy.requestableTools,
    policy.toolApproval,
  ).includes(toolName);
}

/**
 * Refus définitif d'un outil interdit (#69) : discriminé par `cause`, jamais reconnu à son texte
 * (`reason` = `FORBIDDEN_TOOL_MESSAGE`, sans nom d'outil).
 */
export interface ForbiddenToolDenial {
  readonly decision: "deny";
  readonly cause: "forbidden";
  readonly reason: string;
}

export function forbiddenToolDenial(): ForbiddenToolDenial {
  return { decision: "deny", cause: "forbidden", reason: FORBIDDEN_TOOL_MESSAGE };
}

/** Une décision de la garde est-elle le refus d'un outil interdit ? (journal local du bridge) */
export function isForbiddenToolDenial(decision: {
  readonly decision: string;
  readonly cause?: string;
  readonly reason?: string;
}): decision is ForbiddenToolDenial {
  return decision.decision === "deny" && decision.cause === "forbidden";
}

/**
 * Niveau d'un connecteur pour un agent (#207) : réglé sur la fiche de l'agent, une ligne par
 * connecteur (« Jamais », « Demander », « Automatique »). Vaut pour TOUS les outils du serveur MCP
 * du connecteur (`mcp__<id>__<outil>`), annotés ou non, indépendamment de `toolApproval` :
 *  - `never` : chaque appel est refusé sans demande, l'agent reçoit `CONNECTOR_NEVER_MESSAGE` ;
 *  - `ask` : chaque appel est soumis à l'utilisateur, y compris ceux annotés lecture seule ;
 *  - `auto` : chaque appel est exécuté sans demande.
 * Sans réglage (connecteur absent de `ConnectorLevels`) : niveau par défaut, voir
 * `effectiveConnectorLevel`. Même vocabulaire que les niveaux par capacité du web (#203).
 */
export type ConnectorLevel = "never" | "ask" | "auto";

/** Liste ordonnée des niveaux d'un connecteur (ordre d'affichage de la fiche). */
export const CONNECTOR_LEVELS = [
  "never",
  "ask",
  "auto",
] as const satisfies readonly ConnectorLevel[];

/**
 * Niveaux par connecteur d'un agent (#207) : identifiant de connecteur (`TOOL_ID_PATTERN`, celui de
 * sa `SessionToolRef`) → niveau. Un connecteur absent garde le niveau par défaut ; `{}` = tous au
 * défaut. Toujours lu par `connectorLevelOf` (propriétés propres seulement : `constructor` est un
 * identifiant valide).
 */
export type ConnectorLevels = { readonly [toolId: string]: ConnectorLevel | undefined };

/**
 * Au plus autant de niveaux que d'outils d'une entreprise (`MAX_COMPANY_TOOLS`, qui borne aussi
 * `task.assign.tools`). Le web les respecte, le bridge les vérifie à la réception de `task.assign`.
 */
export const MAX_CONNECTOR_LEVELS = MAX_COMPANY_TOOLS;

/**
 * Message renvoyé à l'agent quand il appelle un outil d'un connecteur réglé sur « Jamais » (#207) :
 * refus du bridge, sans `permission.request`. Constante sans gabarit (aucun nom de connecteur).
 */
export const CONNECTOR_NEVER_MESSAGE: string =
  "Ce connecteur n'est pas permis à cet agent : son accès est réglé sur « Jamais ». Ne le redemande pas ; poursuis sans lui, ou termine en expliquant ce qui te manque.";

/** Garde d'une valeur NON fiable (message reçu, corps de requête, base) : est-ce un niveau connu ? */
export function isConnectorLevel(value: unknown): value is ConnectorLevel {
  return (CONNECTOR_LEVELS as readonly unknown[]).includes(value);
}

/**
 * Niveau réglé pour un connecteur, ou `undefined` (défaut) : propriétés propres seulement, et une
 * valeur inconnue vaut absence de réglage.
 */
export function connectorLevelOf(
  levels: ConnectorLevels | undefined,
  toolId: string,
): ConnectorLevel | undefined {
  if (levels === undefined || !Object.prototype.hasOwnProperty.call(levels, toolId)) {
    return undefined;
  }
  const level = levels[toolId];
  return isConnectorLevel(level) ? level : undefined;
}

/**
 * Niveau appliqué à un appel d'outil de connecteur (#207) : le niveau réglé s'il existe ; sinon le
 * défaut, `auto` si le serveur annote l'outil en lecture seule (`readOnlyHint`), `ask` sinon.
 * Indépendant de `toolApproval`.
 */
export function effectiveConnectorLevel(
  level: ConnectorLevel | undefined,
  annotatedReadOnly: boolean,
): ConnectorLevel {
  return level ?? (annotatedReadOnly ? "auto" : "ask");
}

/**
 * Identifiant du serveur MCP d'un nom d'outil `mcp__<id>__<outil>` (#207), si `<id>` respecte
 * `TOOL_ID_PATTERN` (au plus `MAX_TOOL_ID_LENGTH` caractères) et que `<outil>` n'est pas vide ;
 * sinon `undefined`. Règle purement syntaxique : le nom du navigateur (`open_space_browser`) n'est
 * jamais rendu, mais celui d'un serveur interne du bridge peut l'être ; seul l'appelant sait si
 * l'identifiant est un connecteur de la session (`task.assign.tools`, `kind: "connector"`).
 */
export function connectorIdOfTool(toolName: string): string | undefined {
  if (!toolName.startsWith(MCP_TOOL_PREFIX)) return undefined;
  const rest = toolName.slice(MCP_TOOL_PREFIX.length);
  const separator = rest.indexOf("__");
  if (separator <= 0 || separator === rest.length - 2) return undefined;
  const id = rest.slice(0, separator);
  return id.length <= MAX_TOOL_ID_LENGTH && TOOL_ID_PATTERN.test(id) ? id : undefined;
}

/**
 * Droit relevé par « Toujours autoriser » (#207, #209) à partir du nom d'outil et de l'entrée d'une
 * demande de permission : le connecteur du serveur MCP de l'outil (`mcp__<id>__…`), la capacité
 * (`CAPABILITY_TOOLS`) qui le contient (jamais `web`, jamais automatique), ou, pour un appel de
 * l'outil `Skill`, la skill de l'espace de travail qu'il charge (v22, `SkillLevel` → `auto`).
 */
export type AlwaysAllowTarget =
  | { readonly kind: "connector"; readonly connectorId: string }
  | { readonly kind: "capability"; readonly capability: Exclude<AgentCapability, "web"> }
  | { readonly kind: "skill"; readonly skill: string };

/** Capacités qui peuvent être relevées par « Toujours autoriser » (toutes sauf `web`). */
const ALWAYS_ALLOWABLE_CAPABILITIES = [
  "read",
  "edit",
  "commands",
] as const satisfies readonly Exclude<AgentCapability, "web">[];

/**
 * Cible de « Toujours autoriser » pour un appel d'outil (#207, #209), règle unique du site (offre du
 * bouton, `alwaysAllow`) et du bridge (`permission.response.alwaysAllow`). `input` (NON fiable :
 * `permission.request.input` côté site, entrée originale côté bridge) ne compte que pour l'outil
 * `Skill` : la skill nommée par `skillNameOfToolInput`, ou `undefined` sans nom valide (ou skill
 * d'un autre plugin). Pour tout autre outil : `connectorIdOfTool` s'il rend un identifiant, sinon la
 * capacité hors `web` qui contient l'outil, sinon `undefined` (outil web, `Agent`, outil de
 * fonctionnement, navigateur, nom invalide). Règle purement syntaxique : l'appelant vérifie encore
 * que le connecteur est relié à la session (ni plugin, ni serveur interne) et n'est pas réglé sur
 * « Jamais », que la capacité n'est pas « Jamais », que la skill est une skill de l'espace de
 * travail chargée dans la session (bridge), que la version négociée atteint
 * `SKILL_LEVELS_PROTOCOL_VERSION` pour une skill (site), et que la demande ne portait pas sur un
 * fichier auto-exécuté.
 */
export function alwaysAllowTargetOf(
  toolName: string,
  input: unknown,
): AlwaysAllowTarget | undefined {
  if (toolName === SKILL_TOOL_NAME) {
    const skill = skillNameOfToolInput(input);
    return skill === undefined ? undefined : { kind: "skill", skill };
  }
  const connectorId = connectorIdOfTool(toolName);
  if (connectorId !== undefined) return { kind: "connector", connectorId };
  const capability = ALWAYS_ALLOWABLE_CAPABILITIES.find((candidate) =>
    (CAPABILITY_TOOLS[candidate] as readonly string[]).includes(toolName),
  );
  return capability === undefined ? undefined : { kind: "capability", capability };
}

/**
 * Délai laissé à l'utilisateur pour répondre à une `permission.request`. Au-delà, le bridge refuse
 * l'outil à l'agent (qui poursuit sa tâche avec ce refus) et diffuse `permission.resolved` avec
 * `outcome: "timeout"`.
 */
export const PERMISSION_TIMEOUT_MS = 5 * 60_000;

/**
 * Issue d'une `permission.request` :
 *  - `allowed` / `denied` : réponse de l'utilisateur (`permission.response`) ;
 *  - `timeout` : pas de réponse dans les `PERMISSION_TIMEOUT_MS` (l'agent reçoit un refus) ;
 *  - `cancelled` : la demande n'a plus d'objet (tâche interrompue ou terminée, arrêt du bridge,
 *    annulation par le SDK) ; l'agent reçoit un refus s'il attend encore.
 */
export type PermissionOutcome = "allowed" | "denied" | "timeout" | "cancelled";

/**
 * Fichiers et dossiers (relatifs au dossier de travail) dont le contenu s'exécute tout seul chez
 * l'utilisateur, hors de tout confinement : à l'ouverture de l'éditeur, à l'entrée dans le dossier,
 * à un commit… Le bridge y soumet toute écriture à l'utilisateur, même pour un outil autorisé ; le
 * site ne propose pas « Toujours autoriser » pour elle (#207).
 */
export const AUTO_EXECUTED_PATHS: readonly string[] = [
  ".envrc",
  ".vscode",
  ".idea",
  ".husky",
  ".devcontainer",
  // Skills, réglages et hooks de Claude Code : une skill « Automatique » tient à son nom, pas à son
  // contenu ; qui peut la réécrire sans demande la fait exécuter ensuite sans demande (#209).
  ".claude",
];

/** Vrai si le segment désigne un fichier ou dossier auto-exécuté (à n'importe quelle profondeur). */
export function isAutoExecutedSegment(segment: string): boolean {
  return AUTO_EXECUTED_PATHS.includes(segment);
}

/** Vrai si l'un des segments d'un chemin (séparateurs `/` ou `\\`) est auto-exécuté. */
export function isAutoExecutedPath(path: string): boolean {
  return path.split(/[\\/]/).some(isAutoExecutedSegment);
}
