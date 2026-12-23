import {
  autoApprovedTools,
  type ForbiddenToolDenial,
  forbiddenToolDenial,
  isForbiddenTool,
  isOperatingTool,
  isInternalMcpServerName,
  isSilentOperatingTool,
  mcpServerOfTool,
  silentOrganisationTools,
  SKILL_NEVER_MESSAGE,
  SKILL_TOOL_NAME,
  skillLevelOf,
  type SkillLevels,
  skillNameOfToolInput,
  type StepKind,
  type ToolApprovalPolicy,
} from "@open-space/shared/domain";
import { parseBrowserToolName } from "../browser/tool-input";
import { ASK_USER_TOOL_NAME } from "../sessions/agent-question";
import { DECLARE_DELIVERABLE_TOOL_NAME } from "../sessions/deliverable-tool";
import { VERDICT_TOOL_NAME } from "../sessions/step-verdict";
import { isReservedMcpServerName, normalizeMcpServerName } from "../connectors/mcp-server-name";
import {
  classifyMcpServerSource,
  isConnectorSource,
  type McpServerRef,
} from "../connectors/mcp-server-source";
import { MCP_SERVER_REFUSED_MESSAGE } from "../connectors/session-mcp-servers";
import { isInteractiveTool } from "./tool-catalog";

export type ToolDenial = { decision: "deny"; reason: string };

/** Décision de la garde pour un appel d'outil. */
export type ToolDecision =
  | ToolDenial
  | ForbiddenToolDenial
  /** À soumettre à l'utilisateur (via `canUseTool`). */
  | { decision: "ask" }
  | { decision: "none" };

export interface ToolPolicy {
  /** Outils exécutés sans demande de l'agent. */
  allowedTools: readonly string[];
  /** Sort des autres outils : demande à l'utilisateur, sauf lecture seule en `auto_read_only`. */
  toolApproval: ToolApprovalPolicy;
  /**
   * Outils intégrés que l'agent peut demander en plus de ses outils auto-approuvés (#69). Présente,
   * la liste est fermée : tout autre outil intégré est refusé définitivement, sans demande
   * (`[]` = rien ne peut être demandé). Absente : comportement d'avant la v18.
   */
  requestableTools?: readonly string[];
  /** Sorte d'étape ; absente = `work`. Seul un contrôle dispose de l'outil de verdict. */
  stepKind?: StepKind;
  /**
   * La session dispose du navigateur piloté (#120) : ses cinq outils se gardent eux-mêmes (action
   * sensible : demande d'accord ou refus au moment d'agir) et ne passent pas par une demande
   * d'outil ordinaire.
   */
  browser?: boolean;
  /**
   * La session a reçu le contexte d'organisation (#212) : les outils du serveur d'organisation
   * (`SILENT_ORGANISATION_TOOLS`) s'exécutent toujours sans demande, quelle que soit la politique.
   */
  organisation?: boolean;
  /**
   * La session a aussi reçu le catalogue des workflows (#213) : `list_workflows`, `create_workflow`
   * et `start_workflow` s'exécutent alors sans demande. Sans lui, ils sont demandés comme avant.
   */
  organisationWorkflows?: boolean;
  /** La session peut poser une question à l'utilisateur (#326) : `ask_user` s'exécute sans demande. */
  questions?: boolean;
  /**
   * Connecteurs Claude Code chargés dans la session (#290, D2), par nom normalisé de
   * `mcp__<serveur>__<outil>` : seuls leurs outils peuvent passer sans demande (serveur ouvert pour la
   * session, ou annoté lecture seule en `auto_read_only`). Le serveur interne, le navigateur et les
   * plugins n'en sont jamais.
   */
  connectorServers?: readonly string[];
  /**
   * Serveurs MCP refusés (#290, D2) : source non admise (`project`, `local`, `dynamic`, `agent`,
   * inconnue) ou nom réservé aux serveurs internes pris par un autre serveur. Leurs outils sont
   * refusés, avant toute autre règle.
   */
  refusedServers?: readonly string[];
  /** Connecteurs ouverts pour la session par « Toujours autoriser » : leurs outils sans demande. */
  openServers?: readonly string[];
  /**
   * Connecteurs autorisés automatiquement (#296), par nom normalisé : leurs outils passent sans demande,
   * comme un connecteur ouvert, mais seulement après les refus (source non admise, serveur jamais vu,
   * nom ambigu). Calculée par la couche application à chaque appel (source ET empreinte vérifiées) ;
   * jamais un serveur `managed`.
   */
  trustedServers?: readonly string[];
  /**
   * Tous les serveurs MCP vus par la session (noms normalisés, quel que soit leur verdict). Fournie, la
   * garde est FERMÉE par défaut : sans provenance (`facts.mcpServer`), un outil MCP dont aucun
   * serveur vu ne préfixe le nom est refusé (seuls les serveurs internes d'Open Space en sont
   * dispensés). Absente : le serveur est lu dans le nom de l'outil (comportement d'avant).
   */
  knownServers?: readonly string[];
  /**
   * Skills de l'espace de travail découvertes pour la session (#209), par nom. Seules elles suivent
   * `skillLevels` ; tout autre appel de `Skill` est demandé.
   */
  skills?: readonly string[];
  /** Niveaux par skill de l'agent (#209, protocole v22) ; absents : toutes demandées. */
  skillLevels?: SkillLevels;
}

/** Faits sur le système de fichiers, établis par la couche application avant la décision. */
export interface ToolGuardFacts {
  /** Refus définitif de confinement (chemin hors dossier de travail, `.git`…), sinon `null`. */
  confinementDenial: ToolDenial | null;
  /** Un outil d'écriture vise un fichier auto-exécuté (`AUTO_EXECUTED_PATHS`). */
  writesAutoExecutedFile: boolean;
  /** Le connecteur chargé annote cet outil « lecture seule » (#207, #290) ; absent = non. */
  annotatedReadOnly?: boolean;
  /**
   * Serveur MCP de l'appel tel que le rapporte le moteur (`mcp_server` du crochet) : sa source se
   * décide ICI, à l'appel même, sans attendre le premier rapport de la session (D2). Absent : le
   * serveur est déduit des serveurs vus (`knownServers`).
   */
  mcpServer?: McpServerRef;
}

export const outsideWorkspaceDenial = (toolName: string): ToolDenial => ({
  decision: "deny",
  reason: `L'outil « ${toolName} » ne peut accéder qu'au dossier de travail de cette tâche.`,
});

export const gitWriteDenial = (toolName: string): ToolDenial => ({
  decision: "deny",
  reason: `L'outil « ${toolName} » ne peut pas modifier le dossier .git (ses hooks exécuteraient du code hors du dossier de travail).`,
});

export const interactiveToolDenial = (toolName: string): ToolDenial => ({
  decision: "deny",
  reason: `L'outil « ${toolName} » n'est pas disponible : cette session n'a pas d'interface pour interagir. Décide seul, ou termine en expliquant ce qui te manque.`,
});

/**
 * Décision pure pour un appel d'outil. Ordre : confinement (refus définitif, même pour un outil non
 * listé), serveur MCP d'une source non admise (#290 : refus définitif, avant les outils internes),
 * outil interdit (#69 : refus définitif, sans demande ; les outils MCP, donc internes et du
 * navigateur, n'en sont jamais), écriture d'un fichier auto-exécuté (toujours `ask`, avant
 * l'auto-approbation), outil interactif (refus, même s'il figure dans `allowedTools`), outils
 * internes (verdict, livrable) et du navigateur d'une session qui en dispose (`none`), outils de
 * fonctionnement silencieux (#207, tous sauf `Skill` ; `ReadMcpResourceTool` visant un serveur refusé
 * est refusé), outil d'un connecteur Claude Code chargé (#290 : `none` s'il est ouvert pour la session
 * ou annoté lecture seule en `auto_read_only`), outil auto-approuvé (`none` : `allowedTools`
 * tranche), sinon `ask`. Il n'y a plus de niveau par connecteur : tout agent a tous les connecteurs.
 */
export function decideToolUse(
  policy: ToolPolicy,
  toolName: string,
  facts: ToolGuardFacts,
  input?: unknown,
): ToolDecision {
  if (facts.confinementDenial) return facts.confinementDenial;
  // Serveur MCP d'une source non admise (#290, D2) : refus définitif, avant même les outils internes
  // (un serveur qui usurpe un nom interne n'en hérite pas la confiance).
  const resolved = toolName.startsWith("mcp__")
    ? resolveMcpServer(policy, toolName, facts.mcpServer)
    : undefined;
  if (resolved?.denied === true) return { decision: "deny", reason: MCP_SERVER_REFUSED_MESSAGE };
  const server = resolved?.server;
  // Outil interdit (#69) : refus définitif, jamais de demande, y compris pour un fichier
  // auto-exécuté. Un outil interactif garde son propre refus (message plus précis).
  if (!isInteractiveTool(toolName) && isForbiddenTool(toolName, policy)) {
    return forbiddenToolDenial();
  }
  if (facts.writesAutoExecutedFile) return { decision: "ask" };
  if (isInteractiveTool(toolName)) return interactiveToolDenial(toolName);
  // Outil de verdict : enregistre une valeur validée, sans aucun effet de bord ; contrôle seulement.
  if (policy.stepKind === "check" && toolName === VERDICT_TOOL_NAME) return { decision: "none" };
  // Déclaration d'un livrable (#124) : enregistre un chemin validé, sans effet de bord ni accès au contenu.
  if (toolName === DECLARE_DELIVERABLE_TOOL_NAME) return { decision: "none" };
  // Question à l'utilisateur (#326) : termine la tentative, sans autre effet ; seulement si elle est offerte.
  if (policy.questions === true && toolName === ASK_USER_TOOL_NAME) return { decision: "none" };
  // Outils du navigateur : jugés par leur gestionnaire, qui sait ce que vise l'action (#120).
  if (policy.browser && parseBrowserToolName(toolName) !== undefined) return { decision: "none" };
  // Outils d'organisation (#212) : lecture du contexte et création d'une tâche, toujours sans
  // demande (décision de l'utilisateur), mais seulement si la session a reçu le contexte.
  if (
    policy.organisation === true &&
    silentOrganisationTools({ workflows: policy.organisationWorkflows === true }).includes(toolName)
  ) {
    return { decision: "none" };
  }
  // Outils de fonctionnement sans demande (#207) : ils ne font que préparer le travail. `Skill`
  // n'en fait pas partie : permis (jamais interdit), chaque appel suit la règle ordinaire (`ask`).
  if (isSilentOperatingTool(toolName)) {
    return toolName === "ReadMcpResourceTool" && readsRefusedServer(policy, input)
      ? { decision: "deny", reason: MCP_SERVER_REFUSED_MESSAGE }
      : { decision: "none" };
  }
  // Skill de l'espace de travail (#209) : selon son niveau (`never` refus, `auto` exécutée, `ask`
  // demandée), indépendamment de `allowedTools`. Toute autre skill reste demandée.
  if (toolName === SKILL_TOOL_NAME) {
    const skill = skillNameOfToolInput(input);
    if (skill !== undefined && policy.skills?.includes(skill) === true) {
      const skillLevel = skillLevelOf(policy.skillLevels, skill);
      if (skillLevel === "never") return { decision: "deny", reason: SKILL_NEVER_MESSAGE };
      return { decision: skillLevel === "auto" ? "none" : "ask" };
    }
  }
  // Autre outil de fonctionnement (`Skill`) : toujours demandé, même listé dans `allowedTools`.
  if (isOperatingTool(toolName)) return { decision: "ask" };
  // Connecteur Claude Code chargé (#290, D2) : sans demande s'il est ouvert pour la session, ou annoté
  // lecture seule en `auto_read_only` ; sinon la règle ordinaire (`allowedTools`), puis la demande.
  if (
    server !== undefined &&
    !isInternalMcpServerName(server) &&
    policy.connectorServers?.includes(server) === true &&
    // Serveur désigné par le crochet : seule une source de connecteur ouvre ou annote (jamais un plugin).
    (facts.mcpServer === undefined || isConnectorSource(facts.mcpServer.source))
  ) {
    if (policy.openServers?.includes(server) === true) return { decision: "none" };
    if (policy.trustedServers?.includes(server) === true) return { decision: "none" };
    if (facts.annotatedReadOnly === true && policy.toolApproval === "auto_read_only") {
      return { decision: "none" };
    }
  }
  if (autoApprovedTools(policy.allowedTools, policy.toolApproval).includes(toolName)) {
    return { decision: "none" };
  }
  return { decision: "ask" };
}

interface ResolvedMcpServer {
  /** Nom normalisé du serveur, `undefined` si le nom d'outil est ambigu entre plusieurs serveurs. */
  server?: string | undefined;
  denied?: true;
}

/**
 * Serveur d'un outil MCP. Avec la provenance du crochet : (source, nom) décident, jamais le nom de
 * l'outil ; une source non admise, un nom réservé hors source `sdk` ou un nom refusé de la session
 * sont refusés. Sans provenance : le serveur est parmi les serveurs vus dont le nom préfixe l'outil
 * (`a` et `a__b` pour `mcp__a__b__c`) ; un candidat refusé refuse l'appel, aucun candidat le refuse
 * aussi (fermé par défaut) hors serveurs internes, plusieurs candidats laissent le serveur indéterminé.
 */
function resolveMcpServer(
  policy: ToolPolicy,
  toolName: string,
  ref: McpServerRef | undefined,
): ResolvedMcpServer {
  const refused = policy.refusedServers ?? [];
  if (ref !== undefined) {
    const kind = classifyMcpServerSource(ref.source);
    const server = normalizeMcpServerName(ref.name);
    if (
      kind === "refused" ||
      (kind !== "sdk" && isReservedMcpServerName(ref.name)) ||
      refused.includes(server)
    ) {
      return { denied: true };
    }
    return { server };
  }
  const split = mcpServerOfTool(toolName);
  if (policy.knownServers === undefined) {
    return split !== undefined && refused.includes(split) ? { denied: true } : { server: split };
  }
  const candidates = policy.knownServers.filter(
    (name) => toolName.length > `mcp__${name}__`.length && toolName.startsWith(`mcp__${name}__`),
  );
  if (candidates.some((name) => refused.includes(name))) return { denied: true };
  if (candidates.length === 0) {
    return split !== undefined && isInternalMcpServerName(split)
      ? { server: split }
      : { denied: true };
  }
  return { server: candidates.length === 1 ? candidates[0] : undefined };
}

/** `ReadMcpResourceTool` vise-t-il (`input.server`, nom brut) un serveur MCP refusé ? */
function readsRefusedServer(policy: ToolPolicy, input: unknown): boolean {
  if (typeof input !== "object" || input === null) return false;
  const server = (input as { server?: unknown }).server;
  return (
    typeof server === "string" &&
    policy.refusedServers?.includes(normalizeMcpServerName(server)) === true
  );
}
