import { FEATURED_CONNECTORS, featuredConnectorId } from "../domain/catalogue/featured-connectors";
import type { ToolRef } from "../domain/tool";
import type { ToolLinkBridge } from "./tool-link-bridge";

/**
 * Cas d'usage (#193) : à la création de l'entreprise, les connecteurs proposés ajoutés à la liste
 * locale n'ont pas pu être liés. Une fois l'entreprise créée et l'ordinateur relié, leur liaison est
 * demandée ; sinon rien ne part (la ligne disait « à connecter après la création »).
 */
export class LinkFeaturedAfterCreation {
  constructor(private readonly bridge: Pick<ToolLinkBridge, "link">) {}

  execute(created: readonly ToolRef[], bridgeLinked: boolean): void {
    if (!bridgeLinked) return;
    const featured = new Set(FEATURED_CONNECTORS.map(featuredConnectorId));
    for (const tool of created) if (featured.has(tool.id)) this.bridge.link(tool);
  }
}
