"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import { isTokenTooLong, isValidPort } from "../domain/pairing";
import { currentOrigin, currentProtocol, isSafari } from "../infrastructure/browser-environment";
import {
  DOT,
  LABELS,
  TOKEN_HELP,
  heartbeatText,
  rejectionMessage,
  shouldShowSafariHint,
  tokenTooLongMessage,
} from "./bridge-status-view";
import { useSharedBridgeConnection } from "./bridge-connection-provider";

export function BridgeStatusPanel() {
  const { state, pairing, ready, connect, disconnect, forget } = useSharedBridgeConnection();
  const [token, setToken] = useState("");
  const [port, setPort] = useState("");
  const [safari, setSafari] = useState(false);
  const uid = useId();

  useEffect(() => {
    // Valeurs dépendant du navigateur : lues après l'hydratation.
    /* eslint-disable react-hooks/set-state-in-effect */
    setSafari(isSafari());
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  useEffect(() => {
    if (!ready) return;
    /* eslint-disable react-hooks/set-state-in-effect */
    setToken(pairing.token);
    setPort(String(pairing.port));
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [ready, pairing]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    connect(token, Number(port));
  };

  const portNumber = Number(port);
  const portInvalid = port !== "" && !isValidPort(portNumber);
  const tokenTooLong = isTokenTooLong(token);
  const canSubmit = token.trim() !== "" && !tokenTooLong && !portInvalid && port !== "";
  const showSafariHint = shouldShowSafariHint(state, safari, currentProtocol());
  const origin = currentOrigin();

  const input =
    "min-h-11 w-full rounded-md border border-zinc-300 bg-white px-3 py-2 font-mono text-sm text-zinc-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] focus-visible:ring-2 focus-visible:ring-white dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100";
  const btn =
    "min-h-11 rounded-md px-3 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] focus-visible:ring-2 focus-visible:ring-white disabled:cursor-not-allowed disabled:opacity-50";

  return (
    <section aria-label="Connexion au bridge" className="text-left">
      <div className="flex flex-col">
        <p role="status" aria-live="polite" className="flex items-center gap-2 text-sm font-medium">
          <span aria-hidden="true" className={`size-2.5 rounded-full ${DOT[state.status]}`} />
          {LABELS[state.status]}
          {state.status === "connected" && state.bridgeVersion && (
            <span className="font-mono text-xs font-normal text-zinc-500">
              v{state.bridgeVersion}
            </span>
          )}
        </p>

        <p className="mt-1 text-xs text-zinc-500" aria-live="off">
          {heartbeatText(state)}
        </p>

        {state.status === "disconnected" && (
          <p className="mt-2 text-xs text-zinc-600 dark:text-zinc-400" role="status">
            Bridge injoignable. Vérifiez qu&apos;il est lancé et que cette origine
            {origin && <code> {origin}</code>} est autorisée (variable{" "}
            <code>OPEN_SPACE_ALLOWED_ORIGINS</code> du bridge). Nouvelle tentative automatique…
          </p>
        )}
        {state.status === "rejected" && (
          <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-400">
            {rejectionMessage(state)}
          </p>
        )}
        {showSafariHint && (
          <p role="note" className="mt-2 text-xs text-amber-800 dark:text-amber-300">
            Safari peut bloquer les connexions <code>ws://</code> vers votre machine depuis une page
            HTTPS. Utilisez Chrome ou Firefox, ou ouvrez l&apos;app en local sur
            http://localhost:3000.
          </p>
        )}

        <form id={`${uid}-panel`} onSubmit={submit} className="mt-3 flex flex-col gap-3">
          <div>
            <label htmlFor={`${uid}-token`} className="mb-1 block text-xs font-medium">
              Token d&apos;appairage
            </label>
            <input
              id={`${uid}-token`}
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="Collez le token affiché par le bridge"
              aria-invalid={tokenTooLong}
              aria-describedby={
                tokenTooLong ? `${uid}-token-help ${uid}-token-err` : `${uid}-token-help`
              }
              className={input}
            />
            <p id={`${uid}-token-help`} className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
              {TOKEN_HELP}
            </p>
            {tokenTooLong && (
              <p
                id={`${uid}-token-err`}
                role="alert"
                className="mt-1 text-xs text-red-700 dark:text-red-400"
              >
                {tokenTooLongMessage()}
              </p>
            )}
          </div>
          <div>
            <label htmlFor={`${uid}-port`} className="mb-1 block text-xs font-medium">
              Port du bridge
            </label>
            <input
              id={`${uid}-port`}
              type="number"
              inputMode="numeric"
              min={1}
              max={65535}
              value={port}
              onChange={(e) => setPort(e.target.value)}
              aria-invalid={portInvalid}
              aria-describedby={portInvalid ? `${uid}-port-err` : undefined}
              className={input}
            />
            {portInvalid && (
              <p id={`${uid}-port-err`} className="mt-1 text-xs text-red-700 dark:text-red-400">
                Port invalide (1 à 65535).
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={!canSubmit}
              className={`${btn} bg-[#4F46E5] text-white hover:bg-[#4338CA]`}
            >
              Connecter
            </button>
            <button
              type="button"
              onClick={disconnect}
              disabled={state.status === "idle"}
              className={`${btn} border border-zinc-300 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800`}
            >
              Déconnecter
            </button>
            <button
              type="button"
              onClick={() => {
                forget();
                setToken("");
              }}
              className={`${btn} text-red-700 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950`}
            >
              Oublier le token
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}
