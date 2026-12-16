import {
  CAPABILITY_TOOLS,
  connectorIdOfTool,
  isAutoExecutedPath,
  type AgentCapability,
  type ConnectorLevel,
} from "@open-space/shared/domain";

// Règle d'offre du bouton « Toujours autoriser » d'une demande de permission (#207) : fonction pure,
// sans React. Le contexte « agent-sessions » ne connaît pas l'Organisation : l'appelant (la
// composition de l'application) lui décrit l'agent (`GrantAgent`) et les outils de l'entreprise.

/** Ce que la règle a besoin de savoir de l'agent qui demande. */
export interface GrantAgent {
  readonly name: string;
  /** Le CEO est verrouillé : aucun de ses droits ne se règle. */
  readonly isCeo: boolean;
  /** Un agent non restreint n'a pas de capacités réglables (ses connecteurs, si). */
  readonly restricted: boolean;
  readonly capabilityLevels: Readonly<Record<AgentCapability, ConnectorLevel>>;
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
  | (OfferText & { readonly kind: "capability"; readonly capability: AgentCapability });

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

const capabilityOf = (tool: string): AgentCapability | undefined =>
  (Object.keys(CAPABILITY_TOOLS) as AgentCapability[]).find((capability) =>
    (CAPABILITY_TOOLS[capability] as readonly string[]).includes(tool),
  );

const textOf = (scope: string, agent: GrantAgent): OfferText => ({
  scope,
  announcement: `${scope} réglé sur Automatique`,
  hint: `« ${scope} » passera sur Automatique pour ${agent.name}.`,
});

/**
 * Le bouton « Toujours autoriser » d'une demande, ou `null` s'il ne doit pas s'afficher :
 *  - agent inconnu ou CEO verrouillé ;
 *  - outil de connecteur (`mcp__<id>__…`) : proposé, même à un agent non restreint, sauf si le
 *    serveur est un autre outil de l'entreprise (plugin, navigateur : pas de niveau) ;
 *  - outil de capacité : agent restreint, hors web (jamais automatique), capacité pas « Jamais »,
 *    et pas l'écriture d'un fichier auto-exécuté ;
 *  - tout autre outil : rien.
 * `companyTools` à `null` (liste non lue) : le connecteur est nommé par son identifiant.
 */
export function alwaysAllowOffer(args: {
  tool: string;
  input: unknown;
  agent: GrantAgent | null;
  companyTools: readonly CompanyToolInfo[] | null;
  capabilityLabels: Readonly<Record<AgentCapability, string>>;
}): AlwaysAllowOffer | null {
  const { tool, input, agent, companyTools, capabilityLabels } = args;
  if (agent === null || agent.isCeo) return null;
  const connectorId = connectorIdOfTool(tool);
  if (connectorId !== undefined) {
    const known = companyTools?.find((candidate) => candidate.id === connectorId);
    if (known !== undefined && known.kind !== "connector") return null;
    return {
      kind: "connector",
      connectorId,
      ...textOf(`Connecteur ${known?.name ?? connectorId}`, agent),
    };
  }
  const capability = capabilityOf(tool);
  if (capability === undefined || capability === "web") return null;
  if (!agent.restricted || agent.capabilityLevels[capability] === "never") return null;
  if (writesAutoExecutedFile(tool, input)) return null;
  return { kind: "capability", capability, ...textOf(capabilityLabels[capability], agent) };
}
