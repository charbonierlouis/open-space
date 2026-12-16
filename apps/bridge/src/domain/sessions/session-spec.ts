import type {
  ConnectorLevels,
  Id,
  SkillLevels,
  ToolApprovalPolicy,
} from "@open-space/shared/domain";

/**
 * Ce que le bridge (sans état) sait d'un agent pour exécuter une tâche : reçu avec chaque
 * affectation (traduit du DTO `AgentSessionConfig` par l'interface).
 */
export interface SessionSpec {
  agentId: Id;
  systemPrompt: string;
  /** Identifiant de modèle ; vide ou blanc = modèle par défaut du compte. */
  model: string;
  allowedTools: readonly string[];
  toolApproval: ToolApprovalPolicy;
  /**
   * Outils intégrés que l'agent peut demander en plus de ses outils auto-approuvés (#69). Présente,
   * la liste est fermée (`[]` = rien ne peut être demandé) ; absente : agent d'avant la v18.
   */
  requestableTools?: readonly string[];
  /**
   * Niveaux par connecteur de l'agent (#207, protocole v21). Présent : les outils des connecteurs
   * suivent ces niveaux, quelle que soit `toolApproval` ; absent : ancienne règle.
   */
  connectorLevels?: ConnectorLevels;
  /** Niveaux par skill de l'agent (#209, protocole v22) ; absent : toutes les skills sont demandées. */
  skillLevels?: SkillLevels;
  /** Dossier de travail demandé (relatif ou absolu), à résoudre dans la racine autorisée. */
  workingDirectory: string;
}

/** Modèle à utiliser (rogné), `undefined` pour le modèle par défaut. */
export function modelOf(spec: SessionSpec): string | undefined {
  const model = spec.model.trim();
  return model === "" ? undefined : model;
}

/** Prompt système propre à l'agent, à ajouter au prompt d'origine ; `undefined` s'il est blanc. */
export function systemPromptAddition(spec: SessionSpec): string | undefined {
  return spec.systemPrompt.trim() === "" ? undefined : spec.systemPrompt;
}
