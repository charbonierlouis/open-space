import type { OutboundBridgeMessage } from "./bridge-message";

/** Ce que le cœur web demande au bridge ; l'adapter de transport la traduit en `AppCommand`. */
export type BridgeCommand =
  /** S'authentifier auprès du bridge avec le token d'appairage (poignée de main). */
  | { type: "Authenticate"; token: string }
  /** S'appairer avec le code court affiché par le bridge (à usage unique, forme canonique). */
  | { type: "Pair"; code: string }
  /** Transmettre tel quel un message construit par un autre contexte (canal). */
  | { type: "Forward"; message: OutboundBridgeMessage };
