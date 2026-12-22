"use client";

import { APP_PROTOCOL_RANGE } from "../domain/protocol-compatibility";
import { useEffect, useId, useState, type FormEvent } from "react";
import { currentOrigin } from "../infrastructure/browser-environment";
import { useSharedBridgeConnection } from "./bridge-connection-provider";
import { ADVANCED_TEXT, diagnosticLines, portError } from "./advanced-connection-view";

const focusRing =
  "focus-visible:ring-2 focus-visible:ring-focus-halo focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";
const button = `min-h-11 rounded-2xl px-5 text-sm font-bold ${focusRing} disabled:cursor-not-allowed disabled:opacity-50`;

/** Section « Réglages avancés » : port de l'assistant et oubli du code (mots techniques tolérés ici). */
export function AdvancedConnectionSettings() {
  const { state, pairing, ready, changePort, forget } = useSharedBridgeConnection();
  const [port, setPort] = useState(String(pairing.port));
  const [portSynced, setPortSynced] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  // Le port enregistré n'est lu qu'après l'hydratation : on resynchronise le champ une seule fois.
  if (ready && !portSynced) {
    setPortSynced(true);
    setPort(String(pairing.port));
  }

  // L'âge du dernier signe de vie avance chaque seconde tant qu'il y en a un.
  const hasHeartbeat = state.lastHeartbeat !== null;
  useEffect(() => {
    if (!hasHeartbeat) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [hasHeartbeat]);
  const diagnostics = diagnosticLines(state, now, APP_PROTOCOL_RANGE);
  const uid = useId();
  const error = portError(port);
  const origin = currentOrigin();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (error === null && port !== "") changePort(Number(port));
  };

  return (
    <section aria-labelledby={`${uid}-title`} className="mt-6 border-t border-line pt-5">
      <h3 id={`${uid}-title`} className="text-lg font-bold">
        {ADVANCED_TEXT.title}
      </h3>
      <form onSubmit={submit} className="mt-3 flex flex-col gap-2">
        <label htmlFor={`${uid}-port`} className="text-sm font-semibold">
          {ADVANCED_TEXT.portLabel}
        </label>
        <div className="flex gap-2">
          <input
            id={`${uid}-port`}
            type="number"
            inputMode="numeric"
            min={1}
            max={65535}
            value={port}
            onChange={(event) => setPort(event.target.value)}
            aria-invalid={error !== null}
            aria-describedby={`${uid}-port-help${error ? ` ${uid}-port-err` : ""}`}
            className={`min-h-11 w-40 rounded-xl border border-line-strong bg-night px-3 py-2 font-mono text-sm ${focusRing}`}
          />
          <button
            type="submit"
            disabled={error !== null || port === ""}
            className={`${button} border border-line-strong enabled:hover:bg-surface2`}
          >
            {ADVANCED_TEXT.applyPort}
          </button>
        </div>
        <p id={`${uid}-port-help`} className="text-sm text-muted">
          {ADVANCED_TEXT.portHelp}
        </p>
        {error && (
          <p id={`${uid}-port-err`} role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        {origin && (
          <p className="text-sm text-muted">
            {ADVANCED_TEXT.originHelp} Adresse de cette page : <code>{origin}</code>.
          </p>
        )}
      </form>
      {diagnostics.length > 0 && (
        <ul className="mt-4 text-sm text-muted">
          {diagnostics.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      <div className="mt-4">
        <button
          type="button"
          onClick={forget}
          className={`${button} text-danger enabled:hover:bg-danger/10`}
        >
          {ADVANCED_TEXT.forget}
        </button>
        <p className="mt-2 text-sm text-muted">{ADVANCED_TEXT.codeHelp}</p>
      </div>
    </section>
  );
}
