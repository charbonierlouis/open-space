import type { ModelAvailabilityBridge } from "../application/model-availability-bridge";
import type { ChannelLike } from "../infrastructure/bridge-task-execution-link";
import { BridgeModelAvailability } from "../infrastructure/bridge-model-availability";

/** Racine de composition des modèles accessibles : la couche anti-corruption sur le canal du bridge. */
export const composeModelAvailability = (channel: ChannelLike): ModelAvailabilityBridge =>
  new BridgeModelAvailability(channel);
