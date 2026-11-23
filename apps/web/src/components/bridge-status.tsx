"use client";

import { PROTOCOL_VERSION } from "@open-space/shared";
import { useEffect, useId, useState, type FormEvent } from "react";
import type { BridgeState, BridgeStatus } from "@/lib/bridge/client";
import { useBridgeConnection } from "@/lib/bridge/use-bridge-connection";

const LABELS: Record<BridgeStatus, string> = {
  idle: "Bridge déconnecté",
  connecting: "Bridge : connexion…",
  connected: "Bridge connecté",
  disconnected: "Bridge déconnecté",
  rejected: "Bridge : appairage refusé",
};

const DOT: Record<BridgeStatus, string> = {
  idle: "bg-zinc-400",
  connecting: "bg-amber-500 animate-pulse",
  connected: "bg-emerald-500",
  disconnected: "bg-red-500",
  rejected: "bg-red-500",
};

function rejectionMessage(state: BridgeState): string {
  switch (state.rejection) {
    case "protocol_mismatch":
      return `Versions incompatibles : l'app parle le protocole v${PROTOCOL_VERSION}, le bridge v${
        state.bridgeProtocolVersion ?? "?"
      }. Mettez à jour le bridge (ou l'app) puis reconnectez-vous.`;
    case "invalid_token":
      return "Token invalide. Recopiez le token affiché par le bridge dans son terminal, puis cliquez sur Connecter.";
    case "handshake_timeout":
      return "Le bridge n'a pas reçu l'identification à temps.";
    case "invalid_message":
      return "Le bridge a refusé un message illisible.";
    default:
      return "Appairage refusé par le bridge.";
  }
}

function isSafari(): boolean {
  const ua = navigator.userAgent;
  return /Safari\//.test(ua) && !/Chrome\/|Chromium\/|CriOS\/|FxiOS\/|Android/.test(ua);
}

function formatTime(ms: number): string {
  return new Date(ms).toLocaleTimeString("fr-FR");
}

export function BridgeStatusPanel() {
  const { state, pairing, ready, connect, disconnect, forget } = useBridgeConnection();
  const [open, setOpen] = useState(false);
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
    // Sans token enregistré, on ouvre directement le panneau d'appairage.
    if (!pairing.token) setOpen(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [ready, pairing]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    connect(token, Number(port));
  };

  const portNumber = Number(port);
  const portInvalid =
    port !== "" && !(Number.isInteger(portNumber) && portNumber >= 1 && portNumber <= 65535);
  const canSubmit = token.trim() !== "" && !portInvalid && port !== "";
  const failing = state.status === "disconnected" || state.status === "connecting";
  const showSafariHint =
    safari && window.location.protocol === "https:" && state.attempt > 0 && failing;

  const input =
    "w-full rounded-md border border-zinc-300 bg-white px-3 py-2 font-mono text-sm text-zinc-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100";
  const btn =
    "rounded-md px-3 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-50";

  return (
    <section
      aria-label="Connexion au bridge"
      className="w-full max-w-md self-center px-4 pt-4 text-left sm:fixed sm:top-4 sm:right-4 sm:w-96 sm:max-w-[calc(100vw-2rem)] sm:p-0"
    >
      <div className="rounded-xl border border-zinc-200 bg-white/90 p-3 shadow-sm backdrop-blur dark:border-zinc-800 dark:bg-zinc-950/90">
        <div className="flex items-center justify-between gap-3">
          <p
            role="status"
            aria-live="polite"
            className="flex items-center gap-2 text-sm font-medium"
          >
            <span aria-hidden="true" className={`size-2.5 rounded-full ${DOT[state.status]}`} />
            {LABELS[state.status]}
            {state.status === "connected" && state.bridgeVersion && (
              <span className="font-mono text-xs font-normal text-zinc-500">
                v{state.bridgeVersion}
              </span>
            )}
          </p>
          <button
            type="button"
            aria-expanded={open}
            aria-controls={`${uid}-panel`}
            onClick={() => setOpen((o) => !o)}
            className={`${btn} border border-zinc-300 text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800`}
          >
            {open ? "Masquer" : "Appairage"}
          </button>
        </div>

        <p className="mt-1 text-xs text-zinc-500" aria-live="off">
          {state.status !== "connected"
            ? "Aucun battement reçu"
            : state.lastHeartbeat
              ? `Dernier battement reçu à ${formatTime(state.lastHeartbeat)}`
              : "En attente du premier battement…"}
        </p>

        {state.status === "disconnected" && (
          <p className="mt-2 text-xs text-zinc-600 dark:text-zinc-400" role="status">
            Bridge injoignable. Vérifiez qu&apos;il est lancé et que cette origine
            {typeof window !== "undefined" && <code> {window.location.origin}</code>} est autorisée
            (variable <code>OPEN_SPACE_ALLOWED_ORIGINS</code> du bridge). Nouvelle tentative
            automatique…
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

        {open && (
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
                className={input}
              />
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
                className={`${btn} bg-blue-600 text-white hover:bg-blue-700`}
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
        )}
      </div>
    </section>
  );
}
