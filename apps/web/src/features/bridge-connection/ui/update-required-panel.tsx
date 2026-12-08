"use client";

import { useRef, useState } from "react";
import { useSharedBridgeConnection } from "./bridge-connection-provider";
import { updateRequiredView } from "./update-required-view";
import { copyToClipboard } from "./connection-guide-view";

const focusRing =
  "focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]";
const button = `min-h-11 rounded-2xl px-5 text-sm font-bold ${focusRing} disabled:cursor-not-allowed disabled:opacity-50`;
const primary = `${button} bg-[#4F46E5] text-white enabled:hover:bg-[#4338CA]`;
const secondary = `${button} border border-zinc-300 text-[#1C1B22] enabled:hover:bg-zinc-100`;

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
      <code
        ref={ref}
        className="min-w-0 flex-1 rounded-xl bg-[#1C1B22] px-3 py-2.5 font-mono text-sm break-all text-white select-all"
      >
        {command}
      </code>
      <button type="button" onClick={copy} className={secondary}>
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
      <p className="text-sm text-[#3F3E4A]">{view.message}</p>
      {view.updateButton && (
        <div>
          <button
            type="button"
            onClick={requestUpdate}
            disabled={view.updateButton.disabled}
            className={primary}
          >
            {view.updateButton.label}
          </button>
        </div>
      )}
      <p role="status" aria-live="polite" className="min-h-5 text-sm font-semibold">
        {view.progress}
      </p>
      {view.confirmation && (
        <div role="alert" className="rounded-2xl bg-amber-50 p-4 ring-1 ring-amber-300">
          <p className="text-sm font-semibold text-amber-900">{view.confirmation.message}</p>
          <button type="button" onClick={confirmUpdate} className={`${primary} mt-3`}>
            {view.confirmation.confirmLabel}
          </button>
        </div>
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
