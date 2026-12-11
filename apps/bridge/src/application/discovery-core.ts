import {
  DiscoverInstalledTools,
  type DiscoverInstalledToolsDeps,
} from "./discover-installed-tools";
import { DiscoveredEntryRegistry } from "./discovered-entry-registry";
import type { Clock } from "./ports/clock";
import type { ToolApprovalRegistry } from "./ports/tool-approval-registry";
import type { CredentialStore } from "./ports/credential-store";
import { StoreDiscoveredSecrets } from "./store-discovered-secrets";
import type { ToolInspector } from "./tool-inspector";

export interface DiscoveryCoreDeps extends Omit<DiscoverInstalledToolsDeps, "registry"> {
  clock: Clock;
  /** Examen des références (empreinte) du contexte « Liaison des outils ». */
  inspector: ToolInspector;
  credentials: CredentialStore;
  /** Autorisations locales : un outil déjà relié ne voit pas sa clé remplacée par un import. */
  approvals: ToolApprovalRegistry;
}

/** Cas d'usage de la découverte (#148), câblés autour des correspondances `entryId` → source. */
export interface DiscoveryCore {
  discover: DiscoverInstalledTools;
  storeSecrets: StoreDiscoveredSecrets;
  registry: DiscoveredEntryRegistry;
  /** La connexion est fermée : ses correspondances sont oubliées. */
  release(connectionId: string): void;
}

export function createDiscoveryCore(deps: DiscoveryCoreDeps): DiscoveryCore {
  const registry = new DiscoveredEntryRegistry(deps.clock);
  const discover = new DiscoverInstalledTools({ ...deps, registry });
  return {
    discover,
    storeSecrets: new StoreDiscoveredSecrets({
      reader: deps.reader,
      registry,
      inspector: deps.inspector,
      credentials: deps.credentials,
      approvals: deps.approvals,
      logger: deps.logger,
    }),
    registry,
    release: (connectionId) => {
      discover.release(connectionId);
      registry.release(connectionId);
    },
  };
}
