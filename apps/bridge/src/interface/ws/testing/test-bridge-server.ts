import { composeBridge, type ComposeBridgeOptions } from "../../../composition";
import type { BridgeConfig } from "../../../infrastructure/config/load-config";
import {
  FakeCredentialStore,
  FakeHasher,
  FakeLocalConsent,
  FakeProgramResolver,
  FakeToolApprovalRegistry,
} from "../../../testing/fake-tool-ports";
import type { BridgeServer } from "../bridge-server";

/**
 * Serveur du bridge complet pour les tests de bout en bout : la vraie racine de composition, SDK
 * simulable via `queryFn`. Les adapters des outils sont des doubles en mémoire par défaut : un test
 * ne lit ni n'écrit jamais le dossier personnel, le trousseau ou le terminal de l'exécutant.
 */
export function createTestBridgeServer(
  config: BridgeConfig,
  options: ComposeBridgeOptions = {},
): Promise<BridgeServer> {
  return composeBridge(config, {
    ...options,
    tools: {
      hasher: new FakeHasher(),
      resolver: new FakeProgramResolver({ npx: "/usr/bin/npx" }),
      registry: new FakeToolApprovalRegistry(),
      credentials: new FakeCredentialStore(),
      consent: new FakeLocalConsent(),
      ...options.tools,
    },
  });
}
