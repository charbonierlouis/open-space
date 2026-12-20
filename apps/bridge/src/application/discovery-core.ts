import {
  DiscoverInstalledTools,
  type DiscoverInstalledToolsDeps,
} from "./discover-installed-tools";

/** Cas d'usage de la découverte des plugins (#148, #290). */
export interface DiscoveryCore {
  discover: DiscoverInstalledTools;
}

export function createDiscoveryCore(deps: DiscoverInstalledToolsDeps): DiscoveryCore {
  return { discover: new DiscoverInstalledTools(deps) };
}
