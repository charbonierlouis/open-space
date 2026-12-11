import { ConnectFeaturedConnector } from "../application/connect-featured-connector";
import type { ToolLinkBridge } from "../application/tool-link-bridge";
import type { ToolsApi } from "../application/tools-api";
import type { ConnectTool } from "./company-tools-editor";
import { connectOutcomeMessage } from "./company-tools-view";

/**
 * Racine de composition de « Connecter » (#193) : le cas d'usage sur l'API (ou la liste locale de
 * la création) et la demande de liaison du bridge. `linkExpected` faux (création) : une liaison non
 * partie n'est pas une erreur, elle attend la création.
 */
export function composeConnectFeatured(
  tools: Pick<ToolsApi, "add">,
  bridge: Pick<ToolLinkBridge, "link">,
  linkExpected = true,
): ConnectTool {
  const connect = new ConnectFeaturedConnector(tools, bridge);
  return async (connector, existing) =>
    connectOutcomeMessage(await connect.execute(connector, existing), linkExpected);
}
