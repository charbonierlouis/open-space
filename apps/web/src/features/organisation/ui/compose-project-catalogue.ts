import type { ProjectCatalogue } from "../application/project-catalogue";
import {
  BridgeProjectCatalogue,
  type ChannelLike,
} from "../infrastructure/bridge-project-catalogue";
import { BrowserScheduler } from "../infrastructure/system/browser-scheduler";

/** Racine de composition des projets de l'ordinateur : la couche anti-corruption sur le canal du bridge. */
export function composeProjectCatalogue(channel: ChannelLike): ProjectCatalogue {
  return new BridgeProjectCatalogue(channel, new BrowserScheduler());
}
