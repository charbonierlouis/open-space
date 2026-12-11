import {
  featuredConnectorDraft,
  type FeaturedConnector,
} from "../domain/catalogue/featured-connectors";
import type { ToolRef } from "../domain/tool";
import type { CompanyApiFailure } from "./company-api";
import type { ToolLinkBridge } from "./tool-link-bridge";
import type { ToolsApi } from "./tools-api";

/** Issue de « Connecter » : l'outil, et si la demande de liaison est partie. */
export type ConnectOutcome =
  | { readonly ok: true; readonly tool: ToolRef; readonly linkRequested: boolean }
  | { readonly ok: false; readonly error: CompanyApiFailure };

/**
 * Cas d'usage (#193) : « Connecter » un connecteur proposé, en un geste. Ajoute le connecteur à
 * l'entreprise, puis DEMANDE sa liaison (le bridge ouvre la confirmation locale puis le navigateur).
 * Un refus de l'ajout arrête tout : la liaison n'est pas demandée. Déjà ajouté (réessai) : on ne
 * l'ajoute pas deux fois, on redemande seulement la liaison.
 */
export class ConnectFeaturedConnector {
  constructor(
    private readonly tools: Pick<ToolsApi, "add">,
    private readonly bridge: Pick<ToolLinkBridge, "link">,
  ) {}

  async execute(connector: FeaturedConnector, existing?: ToolRef): Promise<ConnectOutcome> {
    let tool = existing;
    if (!tool) {
      const added = await this.tools.add(featuredConnectorDraft(connector));
      if (!added.ok) return { ok: false, error: added.error };
      tool = added.value;
    }
    return { ok: true, tool, linkRequested: this.bridge.link(tool) };
  }
}
