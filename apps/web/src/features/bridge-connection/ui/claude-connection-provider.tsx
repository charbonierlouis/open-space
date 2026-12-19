"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { StartClaudeLogin, type ClaudeLoginState } from "../application/start-claude-login";
import { WatchClaudeSignIn } from "../application/watch-claude-sign-in";
import type { ClaudeSignIn } from "../domain/claude-sign-in";
import { supportsClaudeLogin } from "../domain/claude-login";
import { BrowserScheduler } from "../infrastructure/browser-scheduler";
import { useSharedBridgeConnection } from "./bridge-connection-provider";
import type { ClaudeLoginContext } from "./claude-login-view";

/** La connexion de Claude sur l'ordinateur relié : état, et lancement depuis le site (#163, #216). */
export interface ClaudeConnection extends ClaudeLoginContext {
  /** Lance « Se connecter à Claude » (sans effet si le bridge ne sait pas le faire). */
  readonly startLogin: () => void;
  /** La notification « Claude est connecté » a été vue. */
  readonly dismissConnected: () => void;
}

const ClaudeConnectionContext = createContext<ClaudeConnection | null>(null);

const IDLE: ClaudeLoginState = { phase: "idle" };

/**
 * Une seule surveillance de Claude pour toute la page : la pastille, la fenêtre de connexion, le
 * chat du CEO et les tâches lisent le même état. À placer sous `BridgeConnectionProvider`.
 */
export function ClaudeConnectionProvider({ children }: { children: ReactNode }) {
  const { channel, state } = useSharedBridgeConnection();
  const linked = state.status === "connected";
  const negotiated = linked ? state.negotiatedProtocolVersion : null;

  const [signIn, setSignIn] = useState<ClaudeSignIn>("unknown");
  const [login, setLogin] = useState<ClaudeLoginState>(IDLE);

  // La version négociée change sans recomposer le cas d'usage : il la relit à chaque demande.
  const versionRef = useRef<number | null>(negotiated);
  useEffect(() => {
    versionRef.current = negotiated;
  }, [negotiated]);

  // Le cas d'usage relit le dernier état connu de Claude au lancement (réponse périmée : #216).
  const signInRef = useRef<ClaudeSignIn>(signIn);
  useEffect(() => {
    signInRef.current = signIn;
  }, [signIn]);

  const starterRef = useRef<StartClaudeLogin | null>(null);
  useEffect(() => {
    const useCase = new StartClaudeLogin(
      channel,
      new BrowserScheduler(),
      () => versionRef.current,
      () => signInRef.current,
    );
    starterRef.current = useCase;
    const unsubscribe = useCase.subscribe(setLogin);
    return () => {
      unsubscribe();
      useCase.dispose();
      starterRef.current = null;
      setLogin(IDLE);
    };
  }, [channel]);

  useEffect(() => {
    if (!linked) return;
    const stop = new WatchClaudeSignIn(channel, new BrowserScheduler()).start(setSignIn);
    return () => {
      stop();
      setSignIn("unknown");
    };
  }, [channel, linked]);

  const startLogin = useCallback(() => void starterRef.current?.execute(), []);
  const dismissConnected = useCallback(() => starterRef.current?.dismiss(), []);

  const value = useMemo<ClaudeConnection>(
    () => ({
      linked,
      signIn: linked ? signIn : "unknown",
      login: linked ? login : IDLE,
      supported: supportsClaudeLogin(negotiated),
      startLogin,
      dismissConnected,
    }),
    [linked, signIn, login, negotiated, startLogin, dismissConnected],
  );
  return <ClaudeConnectionContext value={value}>{children}</ClaudeConnectionContext>;
}

export function useClaudeConnection(): ClaudeConnection {
  const connection = useContext(ClaudeConnectionContext);
  if (!connection) {
    throw new Error("useClaudeConnection doit être utilisé sous <ClaudeConnectionProvider>.");
  }
  return connection;
}
