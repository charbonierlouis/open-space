"use client";

import { useCallback, useEffect, useState } from "react";
import type { BridgeChannel } from "../application/bridge-channel";
import { INITIAL_BRIDGE_STATE, type BridgeState } from "../domain/connection-state";
import { pairingAfterConnect, type Pairing } from "../domain/pairing";
import { composeBridgeConnection } from "./compose-bridge-connection";

export interface UseBridgeConnection {
  state: BridgeState;
  /** Appairage courant (token et port) ; `ready` passe à vrai après lecture du stockage. */
  pairing: Pairing;
  ready: boolean;
  /** `input` : code d'appairage court ou long code ; le code est échangé contre un token (jamais stocké). */
  connect: (input: string, port: number) => void;
  disconnect: () => void;
  /**
   * Change le port de l'assistant (cas d'usage `ChangeBridgePort`) : toujours enregistré,
   * reconnexion seulement si une connexion est active ou en cours.
   */
  changePort: (port: number) => void;
  /** Se déconnecte et oublie le token enregistré. */
  forget: () => void;
  /** Demande la mise à jour de l'assistant (écran « mise à jour nécessaire »). */
  requestUpdate: () => void;
  /** Confirme la mise à jour malgré les agents au travail (ils seront interrompus). */
  confirmUpdate: () => void;
  /** Canal neutre vers le bridge (stable) : les autres contextes y lisent et y déposent leurs messages. */
  channel: BridgeChannel;
}

/** Adapter React : compose la fonctionnalité et n'appelle que les cas d'usage et requêtes (jamais la session). */
export function useBridgeConnection(): UseBridgeConnection {
  const [services] = useState(composeBridgeConnection);
  const [state, setState] = useState<BridgeState>(INITIAL_BRIDGE_STATE);
  const [pairing, setPairing] = useState<Pairing>(() => ({
    token: "",
    port: services.defaultPort(),
  }));
  const [ready, setReady] = useState(false);

  useEffect(() => {
    // Pousse l'état courant (il a pu changer avant l'abonnement), puis suit les changements.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- synchronisation avec la session externe
    setState(services.observeBridgeConnection.current());
    return services.observeBridgeConnection.subscribe(setState);
  }, [services]);

  const connect = useCallback(
    (input: string, port: number) => {
      const next = services.connectToBridge.execute(input, port, (token) =>
        setPairing((p) => ({ ...p, token })),
      );
      if (next) setPairing((p) => pairingAfterConnect(p, next));
    },
    [services],
  );

  const disconnect = useCallback(() => services.disconnectFromBridge.execute(), [services]);

  const changePort = useCallback(
    (port: number) => {
      const retained = services.changeBridgePort.execute(port);
      if (retained !== null) setPairing((p) => ({ ...p, port: retained }));
    },
    [services],
  );

  const forget = useCallback(() => {
    services.forgetToken.execute();
    setPairing((p) => ({ ...p, token: "" }));
  }, [services]);

  const requestUpdate = useCallback(() => {
    services.requestBridgeUpdate.execute();
  }, [services]);

  const confirmUpdate = useCallback(() => {
    services.requestBridgeUpdate.confirm();
  }, [services]);

  // Lecture du stockage après l'hydratation, puis connexion automatique si un token existe.
  useEffect(() => {
    const saved = services.loadPairing.execute();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lecture unique du stockage navigateur
    setPairing(saved);
    setReady(true);
    if (saved.token) {
      // Token enregistré : jamais interprété comme un code, même s'il en a la forme.
      const next = services.connectToBridge.withToken(saved.token, saved.port);
      if (next) setPairing({ port: next.port, token: next.token ?? "" });
    }
    return () => services.disconnectFromBridge.execute();
  }, [services]);

  return {
    state,
    pairing,
    ready,
    connect,
    disconnect,
    changePort,
    forget,
    requestUpdate,
    confirmUpdate,
    channel: services.channel,
  };
}
