import {
  CAPABILITY_TOOLS,
  isAutoExecutedPath,
  type AgentCapability,
} from "@open-space/shared/domain";

// Règle d'offre du bouton « Toujours autoriser » d'une demande de permission (#207) : fonction pure,
// sans React. Le contexte « agent-sessions » ne connaît pas l'Organisation : l'appelant (la
// composition de l'application) lui décrit l'agent (`GrantAgent`) et les outils de l'entreprise.

/** Le droit qu'un outil ferait passer en « Automatique », tel que la règle du domaine le désigne. */
export type GrantTarget =
  | { readonly kind: "connector"; readonly connectorId: string }
  | { readonly kind: "capability"; readonly capability: AgentCapability }
  | { readonly kind: "skill"; readonly skill: string };

/**
 * Ce que la vue a besoin de savoir de l'agent qui demande. La règle (CEO, web, capacité ou connecteur
 * « Jamais », agent non restreint) est celle du domaine de l'Organisation, unique pour l'offre et le
 * cas d'usage : la composition la passe ici sous forme de fonction, la vue ne la redéfinit pas.
 */
export interface GrantAgent {
  readonly name: string;
  /** Le droit que « Toujours autoriser » relèverait pour cet outil, ou `null` si le domaine refuse. */
  readonly target: (tool: string, input: unknown) => GrantTarget | null;
}

/** Un outil de l'entreprise, vu par la règle : de quoi nommer un connecteur et écarter un plugin. */
export interface CompanyToolInfo {
  readonly id: string;
  readonly kind: string;
  readonly name: string;
}

/** Le droit que « Toujours autoriser » passerait en « Automatique ». */
export type AlwaysAllowOffer =
  | (OfferText & { readonly kind: "connector"; readonly connectorId: string })
  | (OfferText & { readonly kind: "capability"; readonly capability: AgentCapability })
  | (OfferText & { readonly kind: "skill"; readonly skill: string });

interface OfferText {
  /** Le droit, nommé : « Connecteur Atlassian », « Lancer des commandes ». */
  readonly scope: string;
  /** Résultat annoncé (`aria-live`) une fois le droit enregistré. */
  readonly announcement: string;
  /** Précision lue avec le bouton : ce qui va changer, et pour qui. */
  readonly hint: string;
}

const FILE_PATH_FIELDS = ["file_path", "notebook_path", "path"];

/** L'outil d'écriture vise-t-il un fichier auto-exécuté ? Le bridge demande alors toujours (#207). */
function writesAutoExecutedFile(tool: string, input: unknown): boolean {
  if (!(CAPABILITY_TOOLS.edit as readonly string[]).includes(tool)) return false;
  if (typeof input !== "object" || input === null) return false;
  const record = input as Record<string, unknown>;
  return FILE_PATH_FIELDS.some((name) => {
    const value = record[name];
    return typeof value === "string" && isAutoExecutedPath(value);
  });
}

const textOf = (scope: string, agent: GrantAgent): OfferText => ({
  scope,
  announcement: `${scope} réglé sur Automatique`,
  hint: `« ${scope} » passera sur Automatique pour ${agent.name}.`,
});

/**
 * Le bouton « Toujours autoriser » d'une demande, ou `null` s'il ne doit pas s'afficher :
 *  - agent inconnu, ou outil que la règle du domaine refuse (`GrantAgent.target`) ;
 *  - skill sans bridge v22 (`skillLevelsSupported`) ;
 *  - connecteur qui est un autre outil de l'entreprise (plugin, navigateur : pas de niveau) ;
 *  - écriture d'un fichier auto-exécuté (le bridge demande toujours).
 * `companyTools` à `null` (liste non lue) : le connecteur est nommé par son identifiant.
 */
export function alwaysAllowOffer(args: {
  tool: string;
  input: unknown;
  agent: GrantAgent | null;
  companyTools: readonly CompanyToolInfo[] | null;
  capabilityLabels: Readonly<Record<AgentCapability, string>>;
  /** Le bridge négocié est ≥ v22 (`SKILL_LEVELS_PROTOCOL_VERSION`) : sinon, pas de bouton pour une skill. */
  skillLevelsSupported?: boolean;
}): AlwaysAllowOffer | null {
  const { tool, input, agent, companyTools, capabilityLabels, skillLevelsSupported = false } = args;
  if (agent === null) return null;
  const target = agent.target(tool, input);
  if (target === null) return null;
  if (target.kind === "skill") {
    if (!skillLevelsSupported) return null;
    const scope = `Skill ${target.skill}`;
    return {
      kind: "skill",
      skill: target.skill,
      scope,
      announcement: `${scope} réglée sur Automatique`,
      hint: `« ${scope} » passera sur Automatique pour ${agent.name}.`,
    };
  }
  if (target.kind === "connector") {
    const known = companyTools?.find((candidate) => candidate.id === target.connectorId);
    if (known !== undefined && known.kind !== "connector") return null;
    return {
      kind: "connector",
      connectorId: target.connectorId,
      ...textOf(`Connecteur ${known?.name ?? target.connectorId}`, agent),
    };
  }
  if (writesAutoExecutedFile(tool, input)) return null;
  return {
    kind: "capability",
    capability: target.capability,
    ...textOf(capabilityLabels[target.capability], agent),
  };
}
