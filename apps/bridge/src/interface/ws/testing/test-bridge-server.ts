import { composeBridge, type ComposeBridgeOptions } from "../../../composition";
import type { BridgeConfig } from "../../../infrastructure/config/load-config";
import type { BridgeServer } from "../bridge-server";

/**
 * Serveur du bridge complet pour les tests de bout en bout : la vraie racine de composition, SDK
 * simulable via `queryFn`.
 */
export function createTestBridgeServer(
  config: BridgeConfig,
  options: ComposeBridgeOptions = {},
): Promise<BridgeServer> {
  return composeBridge(config, options);
}
