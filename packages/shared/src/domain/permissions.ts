/**
 * Shared kernel — contexte « Permissions » : sort d'un appel d'outil et cycle de vie d'une demande
 * de permission (voir docs/architecture.md).
 */

/**
 * Politique d'approbation des outils d'un agent (validation par le manager, #4). À ne pas
 * confondre avec le `permissionMode` du SDK Claude Agent, que le bridge fixe toujours à `default`.
 *  - `ask_always` : seuls les `allowedTools` de l'agent sont exécutés sans demande ; tout autre
 *    outil fait l'objet d'une `permission.request` à l'utilisateur.
 *  - `auto_read_only` : comme `ask_always`, mais les outils en lecture seule (`READ_ONLY_TOOLS`)
 *    sont aussi exécutés sans demande, même s'ils ne figurent pas dans `allowedTools`.
 * Dans les deux cas, le confinement des outils fichiers au dossier de travail reste un refus
 * définitif : un accès hors du dossier n'est jamais soumis à l'utilisateur.
 */
export type ToolApprovalPolicy = "ask_always" | "auto_read_only";

/**
 * Outils en lecture seule auto-approuvés par la politique `auto_read_only` (lecture locale,
 * confinée au dossier de travail). `WebFetch` / `WebSearch` n'en font volontairement pas partie :
 * une requête réseau peut faire fuiter des données.
 */
export const READ_ONLY_TOOLS: readonly string[] = ["Read", "Glob", "Grep", "LS"];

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
