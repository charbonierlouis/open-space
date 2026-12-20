import {
  alwaysAllowTargetOf,
  CAPABILITY_TOOLS,
  isForbiddenTool,
  skillLevelOf,
  type SkillLevels,
  type ToolApprovalPolicy,
} from "@open-space/shared/domain";

/** Droit relevé pour le reste de la session par « Toujours autoriser » (#207). */
export type SessionRaise =
  | { kind: "connector"; server: string }
  | { kind: "tools"; tools: string[] }
  | { kind: "skill"; skill: string };

export interface AlwaysAllowContext {
  /** Outil de la demande acceptée. */
  tool: string;
  /** Connecteurs Claude Code chargés dans la session (noms normalisés ; ni plugin, ni interne). */
  connectorServers: readonly string[];
  /** Serveurs refusés (source non admise) : jamais ouverts. */
  refusedServers?: readonly string[];
  allowedTools: readonly string[];
  toolApproval: ToolApprovalPolicy;
  requestableTools?: readonly string[];
  /** Entrée originale (non fiable) de l'outil : sert à `Skill` pour trouver la skill (#209). */
  input?: unknown;
  /** Skills de l'espace de travail chargées dans la session (#209). */
  skills?: readonly string[];
  skillLevels?: SkillLevels;
  /** La demande portait sur l'écriture d'un fichier auto-exécuté. */
  writesAutoExecutedFile?: boolean;
}

/**
 * Droit à relever après « Toujours autoriser » : `alwaysAllowTargetOf` (règle partagée avec le
 * site), puis les garde-fous du bridge. `undefined` = simple accord de cet appel : fichier
 * auto-exécuté, web ou outil sans droit, serveur qui n'est pas un connecteur chargé dans la
 * session (#290), skill hors session ou sur « Jamais » (#209). Une capacité relève seulement ses outils PERMIS : jamais un outil interdit (#69).
 */
export function alwaysAllowRaise(context: AlwaysAllowContext): SessionRaise | undefined {
  if (context.writesAutoExecutedFile === true) return undefined;
  const target = alwaysAllowTargetOf(context.tool, context.input);
  if (target === undefined) return undefined;
  if (target.kind === "skill") {
    // Seule une skill chargée dans la session, pas sur « Jamais » (#209).
    const { skill } = target;
    if (context.skills?.includes(skill) !== true) return undefined;
    if (skillLevelOf(context.skillLevels, skill) === "never") return undefined;
    return { kind: "skill", skill };
  }
  if (target.kind === "connector") {
    const { server } = target;
    if (context.refusedServers?.includes(server) === true) return undefined;
    if (!context.connectorServers.includes(server)) return undefined;
    return { kind: "connector", server };
  }
  const permissions = {
    allowedTools: context.allowedTools,
    toolApproval: context.toolApproval,
    ...(context.requestableTools === undefined
      ? {}
      : { requestableTools: context.requestableTools }),
  };
  if (isForbiddenTool(context.tool, permissions)) return undefined;
  const tools = CAPABILITY_TOOLS[target.capability].filter(
    (tool) => !isForbiddenTool(tool, permissions),
  );
  return { kind: "tools", tools };
}
