"use client";

import { createContext, useContext, type ReactNode } from "react";
import { useBridgeConnection, type UseBridgeConnection } from "./use-bridge-connection";

const BridgeConnectionContext = createContext<UseBridgeConnection | null>(null);

/**
 * Une seule connexion au bridge pour toute la page : l'en-tête (pastille) et la fenêtre de
 * connexion lisent le même état, la connexion ne dépend pas de l'ouverture de la fenêtre.
 */
export function BridgeConnectionProvider({ children }: { children: ReactNode }) {
  const connection = useBridgeConnection();
  return <BridgeConnectionContext value={connection}>{children}</BridgeConnectionContext>;
}

export function useSharedBridgeConnection(): UseBridgeConnection {
  const connection = useContext(BridgeConnectionContext);
  if (!connection) {
    throw new Error("useSharedBridgeConnection doit être utilisé sous <BridgeConnectionProvider>.");
  }
  return connection;
}
