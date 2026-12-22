"use client";

import { useRef, useState } from "react";
import { BUTTON } from "@/shared/ui/button";
import { Callout } from "@/shared/ui/callout";
import { useSharedBridgeConnection } from "./bridge-connection-provider";
import { updateRequiredView } from "./update-required-view";
import { copyToClipboard } from "./connection-guide-view";

const COMMAND =
  "min-w-0 flex-1 rounded-xl border border-line bg-night px-3 py-2.5 font-mono text-sm break-all text-ink select-all";

function CommandLine({ command }: { command: string }) {
  const [copied, setCopied] = useState(false);
  const ref = useRef<HTMLElement>(null);
  const copy = async () => {
    const outcome = await copyToClipboard(
      command,
      typeof navigator !== "undefined" && navigator.clipboard
        ? (text) => navigator.clipboard.writeText(text)
        : undefined,
    );
    if (outcome === "manual" && ref.current) {
      const range = document.createRange();
      range.selectNodeContents(ref.current);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    }
    setCopied(outcome === "copied");
  };
  return (
    <div className="mt-2 flex items-stretch gap-2 max-sm:flex-col">
      <code ref={ref} className={COMMAND}>
        {command}
      </code>
      <button type="button" onClick={copy} className={BUTTON.secondary}>
        {copied ? "Copié" : "Copier"}
      </button>
    </div>
  );
}

/**
 * Écran « Une mise à jour de l'assistant est nécessaire » : bouton pour l'application de bureau,
 * commande pour la ligne de commande. Ne contient aucune règle (textes : `update-required-view`).
 */
export function UpdateRequiredPanel() {
  const { state, requestUpdate, confirmUpdate } = useSharedBridgeConnection();
  const view = updateRequiredView(state);
  if (!view) return null;
  return (
    <section aria-labelledby="update-required-title" className="flex flex-col gap-4">
      <h3 id="update-required-title" className="text-lg font-bold">
        {view.title}
      </h3>
      <Callout tone="warning" title={view.message} />
      {view.updateButton && (
        <button
          type="button"
          onClick={requestUpdate}
          disabled={view.updateButton.disabled}
          className={BUTTON.primary}
        >
          {view.updateButton.label}
        </button>
      )}
      <p role="status" aria-live="polite" className="min-h-5 text-sm font-semibold">
        {view.progress}
      </p>
      {view.confirmation && (
        <Callout tone="warning" title={view.confirmation.message} role="alert">
          <button type="button" onClick={confirmUpdate} className={`self-start ${BUTTON.primary}`}>
            {view.confirmation.confirmLabel}
          </button>
        </Callout>
      )}
      {view.manual && (
        <div>
          <p className="text-sm">{view.manual.intro}</p>
          <CommandLine command={view.manual.command} />
          <p className="mt-3 text-sm">{view.manual.restartIntro}</p>
          <CommandLine command={view.manual.restartCommand} />
        </div>
      )}
    </section>
  );
}
