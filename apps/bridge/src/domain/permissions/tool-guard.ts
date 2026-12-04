import type { StepKind, ToolApprovalPolicy } from "@open-space/shared/domain";
import { parseBrowserToolName } from "../browser/tool-input";
import { DECLARE_DELIVERABLE_TOOL_NAME } from "../sessions/deliverable-tool";
import { VERDICT_TOOL_NAME } from "../sessions/step-verdict";
import { autoApprovedTools } from "./approval-policy";
import { isInteractiveTool } from "./tool-catalog";

export type ToolDenial = { decision: "deny"; reason: string };

/** Décision de la garde pour un appel d'outil. */
export type ToolDecision =
  | ToolDenial
  /** À soumettre à l'utilisateur (via `canUseTool`). */
  | { decision: "ask" }
  | { decision: "none" };

export interface ToolPolicy {
  /** Outils exécutés sans demande de l'agent. */
  allowedTools: readonly string[];
  /** Sort des autres outils : demande à l'utilisateur, sauf lecture seule en `auto_read_only`. */
  toolApproval: ToolApprovalPolicy;
  /** Sorte d'étape ; absente = `work`. Seul un contrôle dispose de l'outil de verdict. */
  stepKind?: StepKind;
  /**
   * La session dispose du navigateur piloté (#120) : ses cinq outils se gardent eux-mêmes (action
   * sensible : demande d'accord ou refus au moment d'agir) et ne passent pas par une demande
   * d'outil ordinaire.
   */
  browser?: boolean;
}

/** Faits sur le système de fichiers, établis par la couche application avant la décision. */
export interface ToolGuardFacts {
  /** Refus définitif de confinement (chemin hors dossier de travail, `.git`…), sinon `null`. */
  confinementDenial: ToolDenial | null;
  /** Un outil d'écriture vise un fichier auto-exécuté (`AUTO_EXECUTED_PATHS`). */
  writesAutoExecutedFile: boolean;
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
 * listé), écriture d'un fichier auto-exécuté (toujours `ask`, avant l'auto-approbation), outil
 * interactif (refus, même s'il figure dans `allowedTools`), outil du navigateur d'une session qui
 * en dispose (`none`), outil auto-approuvé (`none` :
 * `allowedTools` tranche), sinon `ask`.
 */
export function decideToolUse(
  policy: ToolPolicy,
  toolName: string,
  facts: ToolGuardFacts,
): ToolDecision {
  if (facts.confinementDenial) return facts.confinementDenial;
  if (facts.writesAutoExecutedFile) return { decision: "ask" };
  if (isInteractiveTool(toolName)) return interactiveToolDenial(toolName);
  // Outil de verdict : enregistre une valeur validée, sans aucun effet de bord ; contrôle seulement.
  if (policy.stepKind === "check" && toolName === VERDICT_TOOL_NAME) return { decision: "none" };
  // Déclaration d'un livrable (#124) : enregistre un chemin validé, sans effet de bord ni accès au contenu.
  if (toolName === DECLARE_DELIVERABLE_TOOL_NAME) return { decision: "none" };
  // Outils du navigateur : jugés par leur gestionnaire, qui sait ce que vise l'action (#120).
  if (policy.browser && parseBrowserToolName(toolName) !== undefined) return { decision: "none" };
  if (autoApprovedTools(policy.allowedTools, policy.toolApproval).includes(toolName)) {
    return { decision: "none" };
  }
  return { decision: "ask" };
}
