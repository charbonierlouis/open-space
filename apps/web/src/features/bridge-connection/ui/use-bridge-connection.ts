"use client";

import { useCallback, useEffect, useState } from "react";
import { INITIAL_BRIDGE_STATE, type BridgeState } from "../domain/connection-state";
import type { Pairing } from "../domain/pairing";
import { composeBridgeConnection } from "./compose-bridge-connection";

export interface UseBridgeConnection {
  state: BridgeState;
  /** Appairage courant (token et port) ; `ready` passe à vrai après lecture du stockage. */
  pairing: Pairing;
  ready: boolean;
  connect: (token: string, port: number) => void;
  disconnect: () => void;
  /**
   * Change le port de l'assistant : reconnexion immédiate si un code est enregistré, sinon le port
   * est retenu pour la prochaine connexion (« Relier » l'enregistre avec le code).
   */
  changePort: (port: number) => void;
  /** Se déconnecte et oublie le token enregistré. */
  forget: () => void;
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
    (token: string, port: number) => {
      const next = services.connectToBridge.execute(token, port);
      if (next) setPairing(next);
    },
    [services],
  );

  const disconnect = useCallback(() => services.disconnectFromBridge.execute(), [services]);

  const changePort = useCallback(
    (port: number) => {
      if (pairing.token) connect(pairing.token, port);
      else setPairing((p) => ({ ...p, port }));
    },
    [pairing.token, connect],
  );

  const forget = useCallback(() => {
    services.forgetToken.execute();
    setPairing((p) => ({ ...p, token: "" }));
  }, [services]);

  // Lecture du stockage après l'hydratation, puis connexion automatique si un token existe.
  useEffect(() => {
    const saved = services.loadPairing.execute();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lecture unique du stockage navigateur
    setPairing(saved);
    setReady(true);
    if (saved.token) connect(saved.token, saved.port);
    return () => services.disconnectFromBridge.execute();
  }, [services, connect]);

  return { state, pairing, ready, connect, disconnect, changePort, forget };
}
