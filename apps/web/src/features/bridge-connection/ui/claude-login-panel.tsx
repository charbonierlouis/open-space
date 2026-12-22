"use client";

import { useClaudeConnection } from "./claude-connection-provider";
import {
  claudeConnectedToast,
  claudeLoginButton,
  claudeLoginPanel,
  type ClaudeLoginFailureView,
} from "./claude-login-view";
import { useEffect, useId } from "react";
import { BUTTON } from "@/shared/ui/button";
import { Callout } from "@/shared/ui/callout";

const COMMAND = "rounded-xl bg-night px-3 py-2 font-mono text-[13px] break-all text-ink select-all";

/** Notification « Claude est connecté » : visible 6 s, puis retour au repos. */
const TOAST_MS = 6_000;

/** Bouton « Se connecter à Claude » à côté de la pastille (#216) ; absent quand il n'a pas lieu d'être. */
export function ClaudeLoginHeaderButton() {
  const { startLogin, ...context } = useClaudeConnection();
  const button = claudeLoginButton(context);
  if (!button) return null;
  return <ClaudeLoginHeaderView button={button} onClick={startLogin} />;
}

/** Le bouton d'en-tête ; après un échec du lancement, une alerte dit pourquoi et quoi faire (#216). */
export function ClaudeLoginHeaderView({
  button,
  onClick,
}: {
  button: { label: string; failure: ClaudeLoginFailureView | null };
  onClick: () => void;
}) {
  const failureId = useId();
  const { failure } = button;
  return (
    <div className="relative">
      <button
        type="button"
        onClick={onClick}
        aria-describedby={failure ? failureId : undefined}
        className={`${BUTTON.primary} h-12 hover:bg-accent-hover max-sm:px-3`}
      >
        {button.label}
      </button>
      {failure && (
        <div
          id={failureId}
          role="alert"
          className={`absolute top-full right-0 z-30 mt-2 flex w-72 max-w-[calc(100vw-1.5rem)] flex-col gap-2 rounded-xl border bg-surface2 p-4 text-ink shadow-[0_8px_24px_rgba(0,0,0,0.5)] ${failure.tone === "error" ? "border-danger" : "border-warning"}`}
        >
          <p className="text-sm font-bold">
            <span
              aria-hidden="true"
              className={failure.tone === "error" ? "text-danger" : "text-warning"}
            >
              ⚠{" "}
            </span>
            {failure.title}
          </p>
          <p className="text-[13px] leading-relaxed text-muted">{failure.body}</p>
          {failure.command && <code className={COMMAND}>{failure.command}</code>}
        </div>
      )}
    </div>
  );
}

/** Encart de la fenêtre de connexion : invitation, attente, échecs du lancement, bridge ancien. */
export function ClaudeLoginPanel() {
  const { startLogin, ...context } = useClaudeConnection();
  const view = claudeLoginPanel(context);
  if (!view) return null;
  switch (view.kind) {
    case "offer":
      return (
        <>
          <Callout tone="warning" title={view.title}>
            <p className="text-sm leading-relaxed text-muted">{view.body}</p>
          </Callout>
          <button type="button" onClick={startLogin} className={BUTTON.primary}>
            {view.action}
          </button>
          <p className="text-[13px] leading-relaxed text-muted">{view.reassurance}</p>
        </>
      );
    case "starting":
      return (
        <p role="status" className="text-sm font-semibold text-ink">
          {view.title}
        </p>
      );
    case "waiting":
      return (
        <>
          <Callout tone="info" title={view.title} role="status">
            <p className="text-sm leading-relaxed text-muted">{view.body}</p>
            <p className="flex items-center gap-2.5 text-sm font-bold">
              <span
                aria-hidden="true"
                className="size-2 rounded-full bg-accent motion-safe:animate-pulse"
              />
              {view.hint}
            </p>
          </Callout>
          <p className="text-[13px] leading-relaxed text-muted">{view.footnote}</p>
        </>
      );
    case "failed":
      return (
        <Callout
          tone={view.tone === "error" ? "danger" : "warning"}
          title={view.title}
          role="alert"
        >
          <p className="text-sm leading-relaxed text-muted">{view.body}</p>
          {view.command && <code className={COMMAND}>{view.command}</code>}
          <button type="button" onClick={startLogin} className={`self-start ${BUTTON.primary}`}>
            {view.retry}
          </button>
        </Callout>
      );
    case "manual":
      return (
        <Callout tone="warning" title={view.title}>
          <p className="text-sm leading-relaxed text-muted">{view.body}</p>
          <p className="text-[13px] leading-relaxed text-muted">{view.note}</p>
        </Callout>
      );
  }
}

/** Notification « Claude est connecté » (région vocale `role="status"`), 6 s après la détection. */
export function ClaudeConnectedToast() {
  const { login, dismissConnected } = useClaudeConnection();
  const toast = claudeConnectedToast(login);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(dismissConnected, TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast, dismissConnected]);
  return (
    <div className="pointer-events-none fixed top-[9.5rem] right-6 z-40 max-sm:inset-x-3 max-sm:right-3">
      <div role="status" className={toast ? undefined : "sr-only"}>
        {toast && (
          <div className="pointer-events-auto shadow-[0_8px_24px_rgba(0,0,0,0.5)]">
            <Callout tone="success" title={toast.title}>
              <p className="text-[13px] text-muted">{toast.detail}</p>
            </Callout>
          </div>
        )}
      </div>
    </div>
  );
}
