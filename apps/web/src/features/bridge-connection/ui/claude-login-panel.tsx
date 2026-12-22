"use client";

import { useClaudeConnection } from "./claude-connection-provider";
import {
  claudeConnectedToast,
  claudeLoginButton,
  claudeLoginPanel,
  type ClaudeLoginFailureView,
} from "./claude-login-view";
import { useEffect, useId } from "react";

const focusRing =
  "focus-visible:ring-2 focus-visible:ring-focus-halo focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";
const primary = `min-h-11 self-start rounded-xl bg-accent px-5 text-sm font-bold text-on-accent hover:bg-accent-hover ${focusRing}`;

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
        className={`flex h-12 items-center rounded-2xl bg-accent px-4 text-sm font-bold text-on-accent shadow-[0_2px_12px_rgba(79,70,229,0.35)] hover:bg-accent-hover ${focusRing} max-sm:px-3`}
      >
        {button.label}
      </button>
      {failure && (
        <div
          id={failureId}
          role="alert"
          className={`absolute top-full right-0 z-30 mt-2 flex w-72 max-w-[calc(100vw-1.5rem)] flex-col gap-2 rounded-2xl p-4 shadow-[0_6px_20px_rgba(28,27,34,0.2)] ${failure.tone === "error" ? "bg-danger/10 text-danger" : "bg-warning/10 text-warning"}`}
        >
          <p className="text-sm font-extrabold">{failure.title}</p>
          <p className="text-[13px] leading-relaxed">{failure.body}</p>
          {failure.command && (
            <code className="rounded-[10px] bg-surface2 px-3 py-2 font-mono text-[13px] text-muted select-all">
              {failure.command}
            </code>
          )}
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
          <section className="flex flex-col gap-3.5 rounded-2xl bg-warning/10 p-4">
            <h3 className="text-[15px] font-extrabold text-warning">{view.title}</h3>
            <p className="text-sm leading-relaxed text-warning">{view.body}</p>
            <button type="button" onClick={startLogin} className={primary}>
              {view.action}
            </button>
          </section>
          <p className="text-[13px] leading-relaxed text-ink">{view.reassurance}</p>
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
          <section
            role="status"
            className="flex flex-col gap-3 rounded-2xl bg-accent/10 p-4 text-ink"
          >
            <h3 className="text-[15px] font-extrabold">{view.title}</h3>
            <p className="text-sm leading-relaxed text-ink">{view.body}</p>
            <p className="flex items-center gap-2.5 text-sm font-semibold text-ink">
              <span
                aria-hidden="true"
                className="size-2 rounded-full bg-accent motion-safe:animate-pulse"
              />
              {view.hint}
            </p>
          </section>
          <p className="text-[13px] leading-relaxed text-ink">{view.footnote}</p>
        </>
      );
    case "failed":
      return (
        <section
          role="alert"
          className={`flex flex-col gap-3 rounded-2xl p-4 ${view.tone === "error" ? "bg-danger/10 text-danger" : "bg-warning/10 text-warning"}`}
        >
          <h3 className="text-[15px] font-extrabold">{view.title}</h3>
          <p className="text-sm leading-relaxed">{view.body}</p>
          {view.command && (
            <code className="rounded-[10px] bg-surface2 px-3 py-2.5 font-mono text-[13px] text-muted select-all">
              {view.command}
            </code>
          )}
          <button type="button" onClick={startLogin} className={primary}>
            {view.retry}
          </button>
        </section>
      );
    case "manual":
      return (
        <section className="flex flex-col gap-2.5 rounded-2xl bg-warning/10 p-4 text-warning">
          <h3 className="text-[15px] font-extrabold">{view.title}</h3>
          <p className="text-sm leading-relaxed">{view.body}</p>
          <p className="text-[13px] leading-relaxed text-ink">{view.note}</p>
        </section>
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
          <div className="pointer-events-auto flex items-center gap-3 rounded-2xl bg-success/10 px-[18px] py-3.5 shadow-[0_6px_20px_rgba(28,27,34,0.15)]">
            <svg
              aria-hidden="true"
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="var(--color-success)"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M20 6L9 17l-5-5" />
            </svg>
            <div className="flex flex-col gap-0.5">
              <strong className="text-sm text-success">{toast.title}</strong>
              <span className="text-[13px] text-success">{toast.detail}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
