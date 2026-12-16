import type { Id, ToolApprovalPolicy } from "@open-space/shared/domain";
import { isUnrestrictedAgent, type Agent } from "../domain/agent";
import { capabilityLevelsOf } from "../domain/tool-policy";
import type { Office } from "../domain/office";
import type { Roster } from "../domain/roster";
import { modelBadgeLabel } from "./model-choice-view";
import { seatsLabel, toAvatar, type AvatarView } from "./office-cards-view";

/** Recherche et filtre de la liste « Mon équipe » (`officeId` nul : tous les bureaux). */
export interface TeamFilter {
  readonly query: string;
  readonly officeId: Id | null;
}

/** Badge d'un agent d'avant les permissions (#69), précédé d'un préfixe lu seulement par les lecteurs d'écran. */
export const UNRESTRICTED_BADGE = "Non restreint";
export const PERMISSIONS_BADGE_PREFIX = "Permissions : ";

/** Une ligne de la liste : l'avatar à la couleur de l'agent, prénom, métier et façon de travailler. */
export interface TeamRowView extends AvatarView {
  readonly role: string;
  readonly color: string;
  readonly badge: string;
  /** Modèle Claude de l'agent, en un mot (#125). */
  readonly modelBadge: string;
  /** Agent embauché avant les permissions (#69) : ses actions ne sont pas restreintes. */
  readonly unrestricted: boolean;
}

/** Les agents d'un bureau : « Studio Web · 3 / 6 postes » (effectif réel du bureau, filtre ou non). */
export interface TeamGroupView {
  readonly officeId: Id;
  readonly officeName: string;
  readonly countLabel: string;
  readonly rows: readonly TeamRowView[];
}

/** Badge de la ligne : la façon de travailler, en mots simples. */
export function approvalBadge(policy: ToolApprovalPolicy): string {
  return policy === "ask_always" ? "Demande avant" : "Lit librement";
}

export const ACTS_FREELY_BADGE = "Agit sans demander";

/**
 * Badge d'une ligne. Un agent restreint est lu depuis ses droits réels : modifier ou lancer des
 * commandes en automatique s'exécute sans demande, quelle que soit la politique (#203). Les autres
 * gardent le libellé de leur politique.
 */
export function teamBadge(agent: Agent): string {
  if (!isUnrestrictedAgent(agent) && agent.kind !== "ceo") {
    const levels = capabilityLevelsOf(agent);
    if (levels.edit === "auto" || levels.commands === "auto") return ACTS_FREELY_BADGE;
  }
  return approvalBadge(agent.toolApproval);
}

/** Minuscules sans accents, pour chercher « eloise » et trouver « Éloïse ». */
function searchable(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("fr").trim();
}

function matches(agent: Agent, query: string): boolean {
  const wanted = searchable(query);
  return (
    wanted === "" ||
    searchable(agent.name).includes(wanted) ||
    searchable(agent.role).includes(wanted)
  );
}

function toRow(agent: Agent): TeamRowView {
  return {
    ...toAvatar(agent),
    role: agent.role,
    color: agent.appearance.color,
    badge: teamBadge(agent),
    modelBadge: modelBadgeLabel(agent.model),
    unrestricted: isUnrestrictedAgent(agent),
  };
}

/**
 * Agents groupés par bureau, dans l'ordre des bureaux. La recherche porte sur le prénom ou le métier ;
 * avec une recherche, les bureaux sans résultat disparaissent. Le filtre garde un seul bureau (même
 * vide, quand rien n'est recherché).
 */
export function teamGroups(
  offices: readonly Office[],
  agentsByOffice: Roster,
  filter: TeamFilter,
): TeamGroupView[] {
  const searching = searchable(filter.query) !== "";
  return offices
    .filter((office) => filter.officeId === null || office.id === filter.officeId)
    .map((office) => {
      const agents = agentsByOffice[office.id] ?? [];
      return {
        officeId: office.id,
        officeName: office.name,
        countLabel: `${office.name} · ${seatsLabel(agents.length, office.seats)}`,
        rows: agents.filter((agent) => matches(agent, filter.query)).map(toRow),
      };
    })
    .filter((group) => !searching || group.rows.length > 0);
}

/** Le bureau filtré a été fermé : retour à « tous les bureaux » (la recherche est gardée). */
export function reconcileFilter(filter: TeamFilter, offices: readonly Office[]): TeamFilter {
  if (filter.officeId === null || offices.some((office) => office.id === filter.officeId)) {
    return filter;
  }
  return { ...filter, officeId: null };
}

/** Échap dans la recherche : vider une recherche non vide, sinon laisser fermer le tiroir. */
export function searchEscape(query: string): "clear" | "close" {
  return query === "" ? "close" : "clear";
}

/** Choix du filtre par bureau (la valeur vide = tous). */
export function officeFilterChoices(
  offices: readonly Office[],
): { value: string; label: string }[] {
  return [
    { value: "", label: "Tous les bureaux" },
    ...offices.map((office) => ({ value: office.id, label: office.name })),
  ];
}

/**
 * Ce que dit un bureau sans agent dans la liste. Quand la liste a déjà son propre message vide (filtre
 * sur un bureau vide), le groupe se tait : le message n'apparaît qu'une fois.
 */
export function groupEmptyMessage(group: TeamGroupView, listMessage: string | null): string | null {
  return group.rows.length === 0 && listMessage === null ? "Aucun agent pour l'instant." : null;
}

/** Ce que dit la liste quand elle n'affiche aucune ligne (`null` : rien à dire). */
export function teamEmptyMessage(
  filter: TeamFilter,
  totalAgents: number,
  shownRows: number,
): string | null {
  if (shownRows > 0) return null;
  if (totalAgents === 0) {
    return "Personne dans l'équipe pour l'instant. Embauchez un premier agent depuis la Boutique.";
  }
  const query = filter.query.trim();
  if (query !== "") return `Aucun agent ne correspond à « ${query} ».`;
  if (filter.officeId !== null) return "Aucun agent dans ce bureau pour l'instant.";
  return null;
}
