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
  "focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]";
const primary = `min-h-11 self-start rounded-xl bg-[#4F46E5] px-5 text-sm font-bold text-white hover:bg-[#4338CA] ${focusRing}`;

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
        className={`flex h-12 items-center rounded-2xl bg-[#4F46E5] px-4 text-sm font-bold text-white shadow-[0_2px_12px_rgba(79,70,229,0.35)] hover:bg-[#4338CA] ${focusRing} max-sm:px-3`}
      >
        {button.label}
      </button>
      {failure && (
        <div
          id={failureId}
          role="alert"
          className={`absolute top-full right-0 z-30 mt-2 flex w-72 max-w-[calc(100vw-1.5rem)] flex-col gap-2 rounded-2xl p-4 shadow-[0_6px_20px_rgba(28,27,34,0.2)] ${failure.tone === "error" ? "bg-[#FEE2E2] text-[#7F1D1D]" : "bg-[#FEF3C7] text-[#78350F]"}`}
        >
          <p className="text-sm font-extrabold">{failure.title}</p>
          <p className="text-[13px] leading-relaxed">{failure.body}</p>
          {failure.command && (
            <code className="rounded-[10px] bg-[#1C1B22] px-3 py-2 font-mono text-[13px] text-[#E4E2EC] select-all">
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
          <section className="flex flex-col gap-3.5 rounded-2xl bg-[#FEF3C7] p-4">
            <h3 className="text-[15px] font-extrabold text-[#78350F]">{view.title}</h3>
            <p className="text-sm leading-relaxed text-[#78350F]">{view.body}</p>
            <button type="button" onClick={startLogin} className={primary}>
              {view.action}
            </button>
          </section>
          <p className="text-[13px] leading-relaxed text-[#3F3D4A]">{view.reassurance}</p>
        </>
      );
    case "starting":
      return (
        <p role="status" className="text-sm font-semibold text-[#3F3D4A]">
          {view.title}
        </p>
      );
    case "waiting":
      return (
        <>
          <section
            role="status"
            className="flex flex-col gap-3 rounded-2xl bg-[#EEF2FF] p-4 text-[#1C1B22]"
          >
            <h3 className="text-[15px] font-extrabold">{view.title}</h3>
            <p className="text-sm leading-relaxed text-[#3F3D4A]">{view.body}</p>
            <p className="flex items-center gap-2.5 text-sm font-semibold text-[#3F3D4A]">
              <span
                aria-hidden="true"
                className="size-2 rounded-full bg-[#4F46E5] motion-safe:animate-pulse"
              />
              {view.hint}
            </p>
          </section>
          <p className="text-[13px] leading-relaxed text-[#3F3D4A]">{view.footnote}</p>
        </>
      );
    case "failed":
      return (
        <section
          role="alert"
          className={`flex flex-col gap-3 rounded-2xl p-4 ${view.tone === "error" ? "bg-[#FEE2E2] text-[#7F1D1D]" : "bg-[#FEF3C7] text-[#78350F]"}`}
        >
          <h3 className="text-[15px] font-extrabold">{view.title}</h3>
          <p className="text-sm leading-relaxed">{view.body}</p>
          {view.command && (
            <code className="rounded-[10px] bg-[#1C1B22] px-3 py-2.5 font-mono text-[13px] text-[#E4E2EC] select-all">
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
        <section className="flex flex-col gap-2.5 rounded-2xl bg-[#FEF3C7] p-4 text-[#78350F]">
          <h3 className="text-[15px] font-extrabold">{view.title}</h3>
          <p className="text-sm leading-relaxed">{view.body}</p>
          <p className="text-[13px] leading-relaxed text-[#3F3D4A]">{view.note}</p>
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
          <div className="pointer-events-auto flex items-center gap-3 rounded-2xl bg-[#DCFCE7] px-[18px] py-3.5 shadow-[0_6px_20px_rgba(28,27,34,0.15)]">
            <svg
              aria-hidden="true"
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#166534"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M20 6L9 17l-5-5" />
            </svg>
            <div className="flex flex-col gap-0.5">
              <strong className="text-sm text-[#14532D]">{toast.title}</strong>
              <span className="text-[13px] text-[#166534]">{toast.detail}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
