"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { CheckIcon } from "@/shared/ui/icons";
import { currentProtocol, isSafari } from "../infrastructure/browser-environment";
import { isTokenTooLong } from "../domain/pairing";
import { needsUpdateScreen } from "../domain/connection-state";
import { useSharedBridgeConnection } from "./bridge-connection-provider";
import { UpdateRequiredPanel } from "./update-required-panel";
import {
  ASSISTANT_COMMAND,
  COPY_MESSAGES,
  GUIDE_FOOTER_ACTIONS,
  GUIDE_TEXT,
  STEP_LABEL,
  canRelier,
  codeFieldMasked,
  connectionStatus,
  copyToClipboard,
  guideFooterAction,
  guideFooterLabel,
  isShortCodeInput,
  OPEN_ADVANCED_SETTINGS_LABEL,
  suggestsAdvancedSettings,
  guideSteps,
  shouldShowSafariHint,
  tokenTooLongMessage,
  type CopyOutcome,
  type StatusTone,
  type StepStatus,
} from "./connection-guide-view";

const COPY_MESSAGE_MS = 4000;

const focusRing =
  "focus-visible:ring-2 focus-visible:ring-focus-halo focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";
const button = `min-h-11 rounded-2xl px-5 text-sm font-bold ${focusRing} disabled:cursor-not-allowed disabled:opacity-50`;
const primary = `${button} bg-accent text-on-accent enabled:hover:bg-accent-hover`;
const secondary = `${button} border border-line-strong text-ink enabled:hover:bg-surface2`;

const TONE_DOT: Record<StatusTone, string> = {
  ok: "bg-success",
  pending: "bg-warning motion-safe:animate-pulse",
  problem: "bg-danger",
  neutral: "bg-line-strong",
};

const STEP_BADGE: Record<StepStatus, string> = {
  done: "bg-success text-on-accent",
  current: "bg-accent text-on-accent",
  upcoming: "bg-line text-muted",
};

function StepBadge({ index, status }: { index: number; status: StepStatus }) {
  return (
    <span
      className={`flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-bold ${STEP_BADGE[status]}`}
    >
      {status === "done" ? (
        <CheckIcon className="size-4" />
      ) : (
        <span aria-hidden="true">{index}</span>
      )}
      <span className="sr-only">
        {status === "done" ? "" : `${index}. `}
        {STEP_LABEL[status]}
      </span>
    </span>
  );
}

/** Ordinateur, lien en pointillé, coche : décoratif. */
function LinkIllustration() {
  return (
    <svg aria-hidden="true" viewBox="0 0 240 80" className="mt-6 w-full max-w-60" fill="none">
      <rect
        x="10"
        y="14"
        width="56"
        height="38"
        rx="6"
        stroke="var(--color-accent)"
        strokeWidth="3"
      />
      <path
        d="M28 64h20M38 52v12"
        stroke="var(--color-accent)"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <path
        d="M78 33h82"
        stroke="var(--color-accent)"
        strokeWidth="3"
        strokeDasharray="2 8"
        strokeLinecap="round"
      />
      <circle cx="198" cy="33" r="22" fill="var(--color-success)" />
      <path
        d="M187 33.5l8 8 15-16"
        stroke="#fff"
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Guide « Reliez votre ordinateur » : trois étapes, statut en direct, « Plus tard ». Lit l'état de
 * la connexion partagé ; ne contient aucune règle (messages, étapes et copie : `connection-guide-view`).
 */
export function ConnectionGuide({
  onLater,
  onStart,
  startLabel = GUIDE_TEXT.start,
  onOpenSettings,
}: {
  onLater: () => void;
  onStart: () => void;
  /** Libellé du bouton final une fois relié (décidé par la coque : « Embaucher mon équipe » / « Commencer »). */
  startLabel?: string;
  /** Ouvre la fenêtre Réglages (avancés) ; fourni par la coque. */
  onOpenSettings: () => void;
}) {
  const { state, pairing, ready, connect, disconnect } = useSharedBridgeConnection();
  const [code, setCode] = useState(pairing.token);
  const [codeSynced, setCodeSynced] = useState(false);
  const [codeShown, setCodeShown] = useState(false);
  // Le code enregistré n'est lu qu'après l'hydratation : on resynchronise le champ une seule fois.
  if (ready && !codeSynced) {
    setCodeSynced(true);
    setCode(pairing.token);
  }
  const [copy, setCopy] = useState<CopyOutcome | null>(null);
  const [safari, setSafari] = useState(false);
  const commandRef = useRef<HTMLElement>(null);
  const uid = useId();

  useEffect(() => {
    // Valeur dépendant du navigateur : lue après l'hydratation.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSafari(isSafari());
  }, []);

  // Le message de copie s'efface seul : il ne doit pas rester affiché une fois périmé.
  useEffect(() => {
    if (copy === null) return;
    const timer = setTimeout(() => setCopy(null), COPY_MESSAGE_MS);
    return () => clearTimeout(timer);
  }, [copy]);

  const steps = guideSteps(state);
  const status = connectionStatus(state, { hasToken: pairing.token !== "" });
  const action = guideFooterAction(state);
  const tooLong = isTokenTooLong(code);
  const connected = state.status === "connected";

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (action === "connect" && canRelier(code)) connect(code, pairing.port);
  };

  const copyCommand = async () => {
    const outcome = await copyToClipboard(
      ASSISTANT_COMMAND,
      typeof navigator !== "undefined" && navigator.clipboard
        ? (text) => navigator.clipboard.writeText(text)
        : undefined,
    );
    if (outcome === "manual" && commandRef.current) {
      // Repli : sélectionner le texte pour que l'utilisateur le copie lui-même.
      const range = document.createRange();
      range.selectNodeContents(commandRef.current);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    }
    setCopy(outcome);
  };

  return (
    <form onSubmit={submit} className="grid gap-6 sm:grid-cols-[17rem_1fr]">
      <aside className="flex flex-col items-start rounded-3xl bg-accent/10 p-6 max-sm:p-5">
        <p className="text-lg leading-snug font-bold text-ink">{GUIDE_TEXT.sideTitle}</p>
        <p className="mt-3 text-sm leading-relaxed text-ink">{GUIDE_TEXT.reassurance}</p>
        <LinkIllustration />
      </aside>

      <div className="flex min-w-0 flex-col gap-5">
        {needsUpdateScreen(state) ? (
          <UpdateRequiredPanel />
        ) : (
          <ol className="flex flex-col gap-5">
            <li className="flex gap-3">
              <StepBadge index={1} status={steps[0]} />
              <div className="min-w-0 flex-1">
                <h3 className="font-bold">{GUIDE_TEXT.step1Title}</h3>
                <div className="mt-2 flex items-stretch gap-2 max-sm:flex-col">
                  <code
                    ref={commandRef}
                    className="min-w-0 flex-1 rounded-xl bg-surface2 px-3 py-2.5 font-mono text-sm break-all text-ink select-all"
                  >
                    {ASSISTANT_COMMAND}
                  </code>
                  <button type="button" onClick={copyCommand} className={secondary}>
                    {GUIDE_TEXT.copy}
                  </button>
                </div>
                <p role="status" className="mt-1 min-h-5 text-sm font-semibold text-success">
                  {copy ? COPY_MESSAGES[copy] : ""}
                </p>
                <p className="text-sm text-muted">{GUIDE_TEXT.step1Help}</p>
                <p className="mt-1 text-sm text-muted">{GUIDE_TEXT.commandTip}</p>
              </div>
            </li>

            <li className="flex gap-3">
              <StepBadge index={2} status={steps[1]} />
              <div className="min-w-0 flex-1">
                <h3 className="font-bold">{GUIDE_TEXT.step2Title}</h3>
                <label htmlFor={`${uid}-code`} className="mt-1 mb-1 block text-sm text-muted">
                  {GUIDE_TEXT.codeLabel}
                </label>
                <div className="flex items-stretch gap-2">
                  <input
                    id={`${uid}-code`}
                    // Un code court se recopie en clair ; un long code (secret durable) est masqué.
                    type={codeFieldMasked(code, codeShown, { connected }) ? "password" : "text"}
                    autoComplete="off"
                    spellCheck={false}
                    value={code}
                    onChange={(event) => setCode(event.target.value)}
                    placeholder={GUIDE_TEXT.codePlaceholder}
                    aria-invalid={tooLong}
                    aria-describedby={tooLong ? `${uid}-code-err` : undefined}
                    disabled={connected}
                    className={`min-h-11 min-w-0 flex-1 rounded-xl border border-line-strong bg-night px-3 py-2 font-mono text-sm text-ink disabled:bg-surface2 ${focusRing}`}
                  />
                  {!connected && !isShortCodeInput(code) && (
                    <button
                      type="button"
                      onClick={() => setCodeShown((shown) => !shown)}
                      aria-pressed={codeShown}
                      aria-controls={`${uid}-code`}
                      className={secondary}
                    >
                      {codeShown ? GUIDE_TEXT.hideCode : GUIDE_TEXT.showCode}
                    </button>
                  )}
                </div>
                {tooLong && (
                  <p id={`${uid}-code-err`} role="alert" className="mt-1 text-sm text-danger">
                    {tokenTooLongMessage()}
                  </p>
                )}
              </div>
            </li>

            <li
              className={`flex gap-3 rounded-2xl ${connected ? "bg-success/10 p-3 ring-2 ring-success" : ""}`}
            >
              <StepBadge index={3} status={steps[2]} />
              <div className="min-w-0 flex-1">
                <h3 className="font-bold">{GUIDE_TEXT.step3Title}</h3>
                <p className="text-sm text-muted">{GUIDE_TEXT.step3Help}</p>
              </div>
            </li>
          </ol>
        )}

        {shouldShowSafariHint(state, safari, currentProtocol()) && (
          <p role="note" className="text-sm text-warning">
            {GUIDE_TEXT.safariHint}
          </p>
        )}

        {suggestsAdvancedSettings(state) && (
          <div>
            <button type="button" onClick={onOpenSettings} className={secondary}>
              {OPEN_ADVANCED_SETTINGS_LABEL}
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
          <p className="flex min-w-0 flex-1 basis-60 items-start gap-2 text-sm font-semibold text-ink">
            <span
              aria-hidden="true"
              className={`mt-1.5 size-2.5 shrink-0 rounded-full ${TONE_DOT[status.tone]}`}
            />
            <span>{status.text}</span>
          </p>
          <div className="flex flex-wrap gap-2">
            {action === "disconnect" && (
              <button type="button" onClick={disconnect} className={secondary}>
                {guideFooterLabel(state)}
              </button>
            )}
            {connected ? (
              <button type="button" onClick={onStart} className={primary}>
                {startLabel}
              </button>
            ) : (
              <>
                <button type="button" onClick={onLater} className={secondary}>
                  {GUIDE_TEXT.later}
                </button>
                <button type="submit" disabled={!canRelier(code)} className={primary}>
                  {GUIDE_FOOTER_ACTIONS.connect}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </form>
  );
}
