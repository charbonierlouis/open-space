import type { RejectionReason } from "@open-space/shared/domain";

/** Ce que le bridge signale au cœur de la connexion ; traduit depuis `BridgeEvent` par l'adapter. */
export type ConnectionSignal =
  /** Session authentifiée. */
  | { type: "hello"; protocolVersion: number; bridgeVersion: string }
  /** Appairage refusé (la fermeture suit). */
  | { type: "rejected"; reason: RejectionReason; protocolVersion: number }
  /** Preuve de vie périodique. */
  | { type: "heartbeat" };
