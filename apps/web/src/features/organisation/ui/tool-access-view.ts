import type { Agent } from "../domain/agent";
import type { Office } from "../domain/office";
import type { ToolKind, ToolRef } from "../domain/tool";
import {
  INHERIT_TOOL_ACCESS,
  effectiveTools,
  resolveToolIds,
  type ToolAccess,
} from "../domain/tool-access";

// Modèles de vue des outils d'un bureau, d'un agent et de leurs outils effectifs (#118). Les règles
// (inclusion, intersection, résolution) viennent du domaine (`tool-access.ts`) : rien n'est redit ici.

/** Pastille à initiale, sans logo de service. */
export const toolInitial = (name: string): string =>
  name.trim().charAt(0).toLocaleUpperCase("fr") || "?";

const KIND_LABELS: Record<ToolKind, string> = {
  connector: "Connecteur",
  plugin: "Plugin",
  browser: "Navigateur",
};

const plural = (n: number, one: string, many: string) => (n > 1 ? many : one);

export interface ToolRowView {
  readonly id: string;
  readonly name: string;
  readonly initial: string;
  readonly kindLabel: string;
  readonly checked: boolean;
  readonly disabled: boolean;
  /** Pourquoi la ligne est désactivée par le niveau supérieur (« pas dans ce bureau »). */
  readonly note: string | null;
}

export interface ToolAccessView {
  readonly title: string;
  /** Libellé de l'interrupteur « Tous » (« Tous les outils du bureau »). */
  readonly allLabel: string;
  /** `true` : mode « tous » (hérité), lignes en lecture seule. */
  readonly inherited: boolean;
  /** « Tous » ou « Sélection » : distingue le mode sans dépendre de la couleur. */
  readonly modeLabel: string;
  readonly summary: string;
  readonly rows: readonly ToolRowView[];
  /** Message quand il n'y a rien à choisir. */
  readonly empty: string | null;
}

export interface ToolAccessInput {
  readonly level: "office" | "agent";
  /** Nom de l'agent (titre « Outils de Léa ») ; ignoré pour un bureau. */
  readonly subjectName: string;
  /** Niveau supérieur : l'entreprise (bureau, agent sans bureau) ou le bureau (agent). */
  readonly parent?: "company" | "office";
  /** Tous les outils de l'entreprise, dans l'ordre : ceux que le niveau supérieur n'offre pas sont désactivés. */
  readonly companyTools: readonly ToolRef[];
  /** Identifiants que le niveau supérieur propose. */
  readonly offeredIds: readonly string[];
  readonly access: ToolAccess;
}

/** Outils proposés à un niveau, selon le mode (« tous » en lecture, ou sélection explicite à cocher). */
export function toolAccessView(input: ToolAccessInput): ToolAccessView {
  const parent = input.parent ?? "company";
  const offered = new Set(input.offeredIds);
  const chosen = new Set(resolveToolIds(input.access, input.offeredIds));
  const inherited = input.access.mode === "inherit";
  const rows = input.companyTools.map((tool): ToolRowView => {
    const isOffered = offered.has(tool.id);
    return {
      id: tool.id,
      name: tool.name,
      initial: toolInitial(tool.name),
      kindLabel: KIND_LABELS[tool.kind],
      checked: chosen.has(tool.id),
      disabled: !isOffered || inherited,
      note: isOffered ? null : parent === "office" ? "pas dans ce bureau" : "pas dans l'entreprise",
    };
  });
  const parentName = parent === "office" ? "du bureau" : "de l'entreprise";
  const total = input.offeredIds.length;
  const summary = inherited
    ? `Tous les outils ${parentName} (${total})`
    : `${chosen.size} ${plural(chosen.size, "outil", "outils")} sur ${total}`;
  return {
    title: input.level === "office" ? "Outils du bureau" : `Outils de ${input.subjectName}`,
    allLabel: `Tous les outils ${parentName}`,
    inherited,
    modeLabel: inherited ? "Tous" : "Sélection",
    summary,
    rows,
    empty:
      input.companyTools.length === 0
        ? "Aucun outil dans l'entreprise : ajoutez-en d'abord."
        : null,
  };
}

/**
 * Interrupteur « Tous » : « tous » revient à hérité ; sinon la sélection explicite part de tout ce que
 * le niveau supérieur propose (rien ne disparaît par surprise). Déjà dans le mode demandé : inchangé.
 */
export function switchAllMode(
  access: ToolAccess,
  all: boolean,
  offeredIds: readonly string[],
): ToolAccess {
  if (all) return access.mode === "inherit" ? access : INHERIT_TOOL_ACCESS;
  if (access.mode === "explicit") return access;
  return { mode: "explicit", toolIds: [...offeredIds] };
}

/** Coche ou décoche un outil proposé ; la sélection reste dans l'ordre du niveau supérieur. */
export function toggleTool(
  access: ToolAccess,
  toolId: string,
  offeredIds: readonly string[],
): ToolAccess {
  if (!offeredIds.includes(toolId)) return access;
  const current = new Set(resolveToolIds(access, offeredIds));
  if (current.has(toolId)) current.delete(toolId);
  else current.add(toolId);
  return { mode: "explicit", toolIds: offeredIds.filter((id) => current.has(id)) };
}

/**
 * Accès à envoyer : une sélection explicite est réduite à ce que le niveau supérieur propose encore (le
 * bureau a pu perdre un outil depuis la saisie : mieux vaut l'écarter que d'être refusé).
 */
export function submittableAccess(access: ToolAccess, offeredIds: readonly string[]): ToolAccess {
  return access.mode === "inherit"
    ? access
    : { mode: "explicit", toolIds: resolveToolIds(access, offeredIds) };
}

/** Même mode et même sélection (l'ordre ne compte pas) : sert à n'activer « Enregistrer » que s'il y a un changement. */
export function sameToolAccess(a: ToolAccess, b: ToolAccess): boolean {
  if (a.mode === "inherit" || b.mode === "inherit") return a.mode === b.mode;
  return a.toolIds.length === b.toolIds.length && a.toolIds.every((id) => b.toolIds.includes(id));
}

export interface EffectiveToolRowView {
  readonly id: string;
  readonly name: string;
  readonly initial: string;
  readonly kindLabel: string;
}

export interface ToolLimitView {
  /** Niveau qui limite : le lien mène à son réglage. */
  readonly level: "office" | "agent";
  readonly text: string;
  readonly linkLabel: string;
}

export interface EffectiveToolsView {
  readonly summary: string;
  readonly rows: readonly EffectiveToolRowView[];
  readonly limits: readonly ToolLimitView[];
}

/** Outils effectifs d'un agent (entreprise ∩ bureau ∩ agent) et niveaux qui les limitent. */
export function effectiveToolsView(input: {
  companyTools: readonly ToolRef[];
  office: Pick<Office, "name" | "toolAccess"> | null;
  agent: Pick<Agent, "name" | "kind" | "toolAccess">;
}): EffectiveToolsView {
  const { companyTools, office, agent } = input;
  if (agent.kind === "ceo") {
    return { summary: "Le CEO n'utilise aucun outil.", rows: [], limits: [] };
  }
  const tools = effectiveTools(companyTools, office, agent);
  const companyIds = companyTools.map((tool) => tool.id);
  const officeIds = office ? resolveToolIds(office.toolAccess, companyIds) : companyIds;
  const agentIds = resolveToolIds(agent.toolAccess, officeIds);
  const limits: ToolLimitView[] = [];
  if (office && officeIds.length < companyIds.length) {
    limits.push({
      level: "office",
      text: `Le bureau « ${office.name} » limite ses outils : ${officeIds.length} sur ${companyIds.length}.`,
      linkLabel: "Régler les outils du bureau",
    });
  }
  if (agentIds.length < officeIds.length) {
    limits.push({
      level: "agent",
      text: `${agent.name} limite ses outils : ${agentIds.length} sur ${officeIds.length}.`,
      linkLabel: `Régler les outils de ${agent.name}`,
    });
  }
  return {
    summary:
      tools.length === 0
        ? "Aucun outil"
        : `${tools.length} ${plural(tools.length, "outil", "outils")}`,
    rows: tools.map((tool) => ({
      id: tool.id,
      name: tool.name,
      initial: toolInitial(tool.name),
      kindLabel: KIND_LABELS[tool.kind],
    })),
    limits,
  };
}
