import type {
  BridgeUpdateState,
  LaunchMode,
  OutdatedSide,
  RejectionReason,
} from "@open-space/shared/domain";

/** Ce que le bridge signale au cœur de la connexion ; traduit depuis `BridgeEvent` par l'adapter. */
export type ConnectionSignal =
  /** Session authentifiée ; `protocolVersion` est la version négociée. */
  | {
      type: "hello";
      protocolVersion: number;
      bridgeVersion: string;
      /** Mode de lancement du bridge ; absent ou `null` chez un bridge ≤ v12. */
      launchMode?: LaunchMode | null;
    }
  /** Appairage refusé (la fermeture suit, sauf session de maintenance). */
  | {
      type: "rejected";
      reason: RejectionReason;
      /** Plus haute version du protocole du bridge. */
      protocolVersion: number;
      /** Plus basse version du bridge ; absente chez un bridge ≤ v12. */
      minProtocolVersion?: number | null;
      outdated?: OutdatedSide | null;
      launchMode?: LaunchMode | null;
      /** Session de maintenance : la connexion reste ouverte pour la seule mise à jour. */
      maintenance?: boolean;
    }
  /** Appairage réussi : le token à conserver pour les reconnexions (jamais journalisé). */
  | { type: "paired"; token: string }
  /** Preuve de vie périodique. */
  | { type: "heartbeat" }
  /** Avancement de la mise à jour de l'assistant. */
  | {
      type: "update_status";
      requestId: string;
      state: BridgeUpdateState;
      runningAgents?: number;
      percent?: number;
      version?: string;
    };
