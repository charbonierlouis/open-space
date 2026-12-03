import { invalid, type OrganisationError } from "./errors";
import { ok, type Result } from "./result";
import { TOOL_ID_PATTERN, type ToolRef } from "./tool";

// Accès aux outils en cascade entreprise → bureau → agent (#116). Un bureau et un agent ne stockent
// que des identifiants d'outils (jamais de copie de `ToolRef`) :
// - `inherit` : tous les outils du niveau supérieur, y compris ceux ajoutés plus tard ;
// - `explicit` : une sélection fermée, qui n'évolue que par retrait.
// Invariants : la sélection d'un bureau est incluse dans celle de l'entreprise, celle d'un agent dans
// celle de son bureau ; retirer un outil à un niveau le retire des niveaux inférieurs.

export type ToolAccess =
  { readonly mode: "inherit" } | { readonly mode: "explicit"; readonly toolIds: readonly string[] };

export const INHERIT_TOOL_ACCESS: ToolAccess = { mode: "inherit" };
export const MAX_ACCESS_TOOLS = 50;

/** Accès tel que l'API le reçoit : à valider par `checkToolAccess`. */
export interface ToolAccessDraft {
  readonly mode: "inherit" | "explicit";
  readonly toolIds?: readonly string[];
}

/** Sélection explicite : identifiants au format slug, sans doublon, au plus `MAX_ACCESS_TOOLS`. */
export function explicitToolAccess(
  toolIds: readonly string[],
): Result<ToolAccess, OrganisationError> {
  const unique = [...new Set(toolIds)];
  if (unique.length > MAX_ACCESS_TOOLS) {
    return invalid("toolIds", `Au plus ${MAX_ACCESS_TOOLS} outils par sélection.`);
  }
  if (!unique.every((id) => TOOL_ID_PATTERN.test(id))) {
    return invalid("toolIds", "Identifiant d'outil invalide.");
  }
  return ok({ mode: "explicit", toolIds: unique });
}

/** Valide un accès reçu : `inherit` sans liste, `explicit` avec sa liste. */
export function checkToolAccess(draft: ToolAccessDraft): Result<ToolAccess, OrganisationError> {
  if (draft.mode === "inherit") {
    return draft.toolIds === undefined
      ? ok(INHERIT_TOOL_ACCESS)
      : invalid("toolIds", "Le mode inherit n'a pas de liste d'outils.");
  }
  if (draft.mode === "explicit") {
    return draft.toolIds === undefined
      ? invalid("toolIds", "Le mode explicit exige la liste des outils.")
      : explicitToolAccess(draft.toolIds);
  }
  return invalid("mode", "Le mode d'accès doit être inherit ou explicit.");
}

/** Identifiants accessibles à ce niveau, dans l'ordre du niveau supérieur (`parentIds`). */
export function resolveToolIds(access: ToolAccess, parentIds: readonly string[]): string[] {
  if (access.mode === "inherit") return [...parentIds];
  const chosen = new Set(access.toolIds);
  return parentIds.filter((id) => chosen.has(id));
}

/** Refuse (explicitement, en nommant les outils) une sélection qui sort de celle du niveau supérieur. */
export function ensureAccessWithin(
  access: ToolAccess,
  parentIds: readonly string[],
): Result<ToolAccess, OrganisationError> {
  if (access.mode === "inherit") return ok(access);
  const allowed = new Set(parentIds);
  const outside = access.toolIds.filter((id) => !allowed.has(id));
  if (outside.length === 0) return ok(access);
  const names = outside.map((id) => `« ${id} »`).join(", ");
  return invalid("toolIds", `Outils absents de la sélection du niveau supérieur : ${names}.`);
}

/** Retire un outil d'une sélection explicite ; `inherit` suit le niveau supérieur, rien à retirer. */
export function withoutTool(access: ToolAccess, toolId: string): ToolAccess {
  if (access.mode === "inherit" || !access.toolIds.includes(toolId)) return access;
  return { mode: "explicit", toolIds: access.toolIds.filter((id) => id !== toolId) };
}

/** Réduit une sélection explicite à ce que le niveau supérieur permet encore (cascade). */
export function narrowToolAccess(access: ToolAccess, allowedIds: readonly string[]): ToolAccess {
  if (access.mode === "inherit") return access;
  const allowed = new Set(allowedIds);
  const kept = access.toolIds.filter((id) => allowed.has(id));
  return kept.length === access.toolIds.length ? access : { mode: "explicit", toolIds: kept };
}

/**
 * Outils effectifs d'un agent : entreprise ∩ bureau ∩ agent, dans l'ordre de l'entreprise. Un agent
 * sans bureau n'est limité que par l'entreprise et lui-même. Le CEO n'a aucun outil : sa session
 * n'agit que par sa décision (#88).
 */
export function effectiveTools(
  companyTools: readonly ToolRef[],
  office: { readonly toolAccess: ToolAccess } | null,
  agent: { readonly kind: "hired" | "ceo"; readonly toolAccess: ToolAccess },
): ToolRef[] {
  if (agent.kind === "ceo") return [];
  const companyIds = companyTools.map((tool) => tool.id);
  const officeIds = office ? resolveToolIds(office.toolAccess, companyIds) : companyIds;
  const allowed = new Set(resolveToolIds(agent.toolAccess, officeIds));
  return companyTools.filter((tool) => allowed.has(tool.id));
}
