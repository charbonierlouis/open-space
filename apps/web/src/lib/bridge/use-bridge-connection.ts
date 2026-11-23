"use client";

import type { BridgeEvent } from "@open-space/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  INITIAL_BRIDGE_STATE,
  createBridgeClient,
  type BridgeClient,
  type BridgeState,
} from "./client";
import {
  bridgeUrl,
  clearPairing,
  defaultPort,
  isValidPort,
  loadPairing,
  savePairing,
  type StoredPairing,
} from "./storage";

export interface UseBridgeConnection {
  state: BridgeState;
  /** Appairage courant (token et port) ; `ready` passe à vrai après lecture du stockage. */
  pairing: StoredPairing;
  ready: boolean;
  connect: (token: string, port: number) => void;
  disconnect: () => void;
  /** Se déconnecte et oublie le token enregistré. */
  forget: () => void;
}

export function useBridgeConnection(onEvent?: (event: BridgeEvent) => void): UseBridgeConnection {
  const [state, setState] = useState<BridgeState>(INITIAL_BRIDGE_STATE);
  const [pairing, setPairing] = useState<StoredPairing>({ token: "", port: defaultPort() });
  const [ready, setReady] = useState(false);
  const clientRef = useRef<BridgeClient | null>(null);
  const onEventRef = useRef(onEvent);

  useEffect(() => {
    onEventRef.current = onEvent;
  });

  const stop = useCallback(() => {
    clientRef.current?.close();
    clientRef.current = null;
  }, []);

  const connect = useCallback(
    (token: string, port: number) => {
      const cleanToken = token.trim();
      if (!cleanToken || !isValidPort(port)) return;
      stop();
      const next = { token: cleanToken, port };
      setPairing(next);
      savePairing(next);
      const client = createBridgeClient({
        url: bridgeUrl(port),
        token: cleanToken,
        onState: setState,
        onEvent: (event) => onEventRef.current?.(event),
      });
      clientRef.current = client;
      client.connect();
    },
    [stop],
  );

  const disconnect = useCallback(() => stop(), [stop]);

  const forget = useCallback(() => {
    stop();
    clearPairing();
    setPairing((p) => ({ ...p, token: "" }));
  }, [stop]);

  // Lecture du stockage après l'hydratation, puis connexion automatique si un token existe.
  useEffect(() => {
    const saved = loadPairing();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lecture unique du stockage navigateur
    setPairing(saved);
    setReady(true);
    if (saved.token) connect(saved.token, saved.port);
    return stop;
  }, [connect, stop]);

  return { state, pairing, ready, connect, disconnect, forget };
}
