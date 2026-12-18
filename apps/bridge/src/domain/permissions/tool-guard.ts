import {
  autoApprovedTools,
  CONNECTOR_NEVER_MESSAGE,
  type ConnectorLevels,
  connectorLevelOf,
  type ForbiddenToolDenial,
  forbiddenToolDenial,
  isForbiddenTool,
  isOperatingTool,
  isSilentOperatingTool,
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
import { DECLARE_DELIVERABLE_TOOL_NAME } from "../sessions/deliverable-tool";
import { VERDICT_TOOL_NAME } from "../sessions/step-verdict";
import { connectorToolLevel } from "../tools/session-tools";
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
  /**
   * Identifiants des connecteurs reliés de la session (#207) : seuls leurs outils `mcp__<id>__…`
   * suivent `connectorLevels` ; le serveur interne et le navigateur n'en sont jamais.
   */
  connectorIds?: readonly string[];
  /**
   * Niveaux par connecteur de l'agent (#207, protocole v21). Présent : l'outil d'un connecteur suit
   * son niveau, indépendamment de `toolApproval` et `allowedTools`. Absent : ancienne règle.
   */
  connectorLevels?: ConnectorLevels;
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
  /** Le serveur relié annote cet outil de connecteur « lecture seule » (#207) ; absent = non. */
  annotatedReadOnly?: boolean;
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
 * listé), outil interdit (#69 : refus définitif, sans demande ; les outils MCP, donc internes et du
 * navigateur, n'en sont jamais), écriture d'un fichier auto-exécuté (toujours `ask`, avant
 * l'auto-approbation), outil interactif (refus, même s'il figure dans `allowedTools`), outils
 * internes (verdict, livrable) et du navigateur d'une session qui en dispose (`none`), outil
 * auto-approuvé (`none` : `allowedTools` tranche), sinon `ask`. Sans demande aussi (#207) : les
 * outils de fonctionnement silencieux, tous sauf `Skill` (sauf `ReadMcpResourceTool` visant un connecteur sur « Jamais », refusé) ;
 * et, quand `connectorLevels` est présent, les outils d'un connecteur relié selon son niveau
 * (`auto` : `none`, `never` : refus, `ask` : `ask`), avant `allowedTools` et `toolApproval`.
 */
export function decideToolUse(
  policy: ToolPolicy,
  toolName: string,
  facts: ToolGuardFacts,
  input?: unknown,
): ToolDecision {
  if (facts.confinementDenial) return facts.confinementDenial;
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
    return toolName === "ReadMcpResourceTool" && readsNeverConnector(policy, input)
      ? { decision: "deny", reason: CONNECTOR_NEVER_MESSAGE }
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
  // Niveau du connecteur (#207) : indépendant de `toolApproval` et de `allowedTools`.
  const level = connectorToolLevel(
    policy.connectorIds,
    policy.connectorLevels,
    toolName,
    facts.annotatedReadOnly === true,
  );
  if (level === "never") return { decision: "deny", reason: CONNECTOR_NEVER_MESSAGE };
  if (level === "auto") return { decision: "none" };
  if (level === "ask") return { decision: "ask" };
  if (autoApprovedTools(policy.allowedTools, policy.toolApproval).includes(toolName)) {
    return { decision: "none" };
  }
  return { decision: "ask" };
}

/** `ReadMcpResourceTool` vise-t-il (`input.server`) un connecteur relié réglé sur « Jamais » ? */
function readsNeverConnector(policy: ToolPolicy, input: unknown): boolean {
  if (typeof input !== "object" || input === null) return false;
  const server = (input as { server?: unknown }).server;
  return (
    typeof server === "string" &&
    policy.connectorIds?.includes(server) === true &&
    connectorLevelOf(policy.connectorLevels, server) === "never"
  );
}
