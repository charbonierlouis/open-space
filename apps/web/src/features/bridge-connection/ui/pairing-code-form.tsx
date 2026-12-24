"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { BUTTON } from "@/shared/ui/button";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { needsUpdateScreen } from "../domain/connection-state";
import { pairingCodeFrom } from "../domain/pairing";
import { currentProtocol, isSafari } from "../infrastructure/browser-environment";
import { useSharedBridgeConnection } from "./bridge-connection-provider";
import { PAIRING_TEXT, pairingCodeView, type PairingCodeView } from "./pairing-code-view";
import { UpdateRequiredPanel } from "./update-required-panel";

const TONE: Record<PairingCodeView["tone"], string> = {
  pending: "text-ink",
  ok: "text-success",
  error: "text-danger",
};

/** Saisie du code et « Plus tard » (« Terminer » une fois relié). Les règles : `pairing-code-view`. */
export function PairingCodeForm({ onLater }: { onLater: () => void }) {
  const { state, pairing, connect } = useSharedBridgeConnection();
  const [code, setCode] = useState("");
  const [malformed, setMalformed] = useState(false);
  const submitted = useRef(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const uid = useId();
  const view = pairingCodeView(state, {
    malformed,
    safari: typeof navigator !== "undefined" && isSafari(),
    protocol: currentProtocol(),
  });

  // Le champ disparaît une fois relié : le focus ne doit pas se perdre avec lui.
  useEffect(() => {
    if (view.connected && submitted.current) closeRef.current?.focus();
  }, [view.connected]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (view.busy) return;
    const valid = pairingCodeFrom(code);
    setMalformed(valid === null);
    if (valid === null) return;
    submitted.current = true;
    connect(valid, pairing.port);
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3">
      {needsUpdateScreen(state) ? (
        <UpdateRequiredPanel />
      ) : (
        !view.connected && (
          <div className="flex flex-col gap-1">
            <label htmlFor={`${uid}-code`} className="text-sm font-bold">
              {PAIRING_TEXT.label}
            </label>
            <div className="flex items-stretch gap-2 max-sm:flex-col">
              <input
                id={`${uid}-code`}
                type="text"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                value={code}
                placeholder={PAIRING_TEXT.placeholder}
                onChange={(event) => {
                  setCode(event.target.value);
                  setMalformed(false);
                }}
                aria-invalid={view.invalidField}
                aria-describedby={`${uid}-status`}
                className={`min-h-11 min-w-0 flex-1 rounded-xl border border-line-strong bg-night px-3 py-2 font-mono text-base text-ink ${FOCUS_RING}`}
              />
              <button
                type="submit"
                // `aria-disabled` : un bouton `disabled` perdrait le focus pendant la liaison.
                aria-disabled={view.busy}
                className={`${BUTTON.primary} hover:bg-accent-hover`}
              >
                {PAIRING_TEXT.submit}
              </button>
            </div>
          </div>
        )
      )}
      {/* Région toujours montée : chaque changement de résultat est annoncé. */}
      <p id={`${uid}-status`} role="status" className={`text-sm font-semibold ${TONE[view.tone]}`}>
        {view.message}
      </p>
      {view.safariHint && (
        <p role="note" className="text-sm text-warning">
          {view.safariHint}
        </p>
      )}
      <button
        ref={closeRef}
        type="button"
        onClick={onLater}
        className={`self-end ${BUTTON.secondary}`}
      >
        {view.connected ? PAIRING_TEXT.close : PAIRING_TEXT.later}
      </button>
    </form>
  );
}
