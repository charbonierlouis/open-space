import {
  AddConnectorByAddress,
  type AddressConnector,
} from "../application/add-connector-by-address";
import type { ToolLinkBridge } from "../application/tool-link-bridge";
import type { ToolProbeBridge } from "../application/tool-probe-bridge";
import type { ToolsApi } from "../application/tools-api";

/**
 * Racine de composition de « Ajouter un autre connecteur » par adresse (#194) : le cas d'usage sur la
 * détection du bridge, l'API des outils et la demande de liaison.
 */
export function composeAddByAddress(
  probe: ToolProbeBridge,
  tools: Pick<ToolsApi, "add">,
  bridge: Pick<ToolLinkBridge, "link">,
): AddressConnector {
  return new AddConnectorByAddress(probe, tools, bridge);
}
