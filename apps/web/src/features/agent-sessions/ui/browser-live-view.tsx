"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
} from "react";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import type { BrowserFrame } from "../domain/session-events";
import {
  STOP_CANCEL_LABEL,
  STOP_CONFIRM_LABEL,
  browserWatchWanted,
  stopQuestion,
  stopWarning,
  type BrowserView,
} from "./browser-view";

const buttonBase = "min-h-11 rounded-xl border px-4 text-sm font-bold " + FOCUS_RING;
const button = `${buttonBase} border-[#D9D6CE] bg-white text-[#1C1B22] disabled:opacity-40`;
const allowButton = `${buttonBase} border-transparent bg-[#4F46E5] text-white`;
const dangerButton = `${buttonBase} border-transparent bg-red-600 text-white disabled:opacity-40`;

const DESKTOP_QUERY = "(min-width: 768px)";
const subscribeDesktop = (listener: () => void) => {
  const query = window.matchMedia(DESKTOP_QUERY);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
};
const isDesktop = () => window.matchMedia(DESKTOP_QUERY).matches;

const subscribePageVisibility = (listener: () => void) => {
  document.addEventListener("visibilitychange", listener);
  return () => document.removeEventListener("visibilitychange", listener);
};
const pageVisible = () => document.visibilityState === "visible";

/**
 * Image du navigateur dessinée dans un canvas, dans le rapport largeur / hauteur de l'image reçue.
 * Le JPEG n'est affiché que comme image (jamais interprété).
 */
function BrowserCanvas({ frame, alt }: { frame: BrowserFrame | null; alt: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const width = frame?.width ?? 1280;
  const height = frame?.height ?? 800;
  const data = frame?.data;

  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!element || !context) return;
    if (data === undefined) {
      context.clearRect(0, 0, element.width, element.height);
      return;
    }
    let cancelled = false;
    const image = new Image();
    image.onload = () => {
      if (!cancelled) context.drawImage(image, 0, 0, element.width, element.height);
    };
    image.src = `data:image/jpeg;base64,${data}`;
    return () => {
      cancelled = true;
    };
  }, [data, width, height]);

  return (
    <div className="relative overflow-hidden rounded-xl border border-[#D9D6CE] bg-[#F1EFEA]">
      <canvas
        ref={canvas}
        role="img"
        aria-label={alt}
        width={width}
        height={height}
        style={{ aspectRatio: `${width} / ${height}` }}
        className="block h-auto w-full"
      />
      {frame === null && (
        <p className="absolute inset-0 flex items-center justify-center text-sm text-[#55546A]">
          En attente de l’image…
        </p>
      )}
    </div>
  );
}

/**
 * Vue en direct du navigateur d'un agent : badge, URL, profil isolé, image, boutons « Prendre la
 * main » / « Arrêter » (confirmation légère), carte d'accord et journal des actions. `shown` : la vue
 * est à l'écran (onglet « En direct » ouvert) ; le flux n'est demandé que dans ce cas et tant que la
 * page est visible. Présentation seule : la logique est dans `browser-view` et les cas d'usage.
 */
export function BrowserLiveView({
  name,
  view,
  frame,
  shown,
  onWatchChange,
  onPrimary,
  onStop,
  onAnswer,
}: {
  name: string;
  view: BrowserView;
  frame: BrowserFrame | null;
  shown: boolean;
  onWatchChange: (watch: boolean) => void;
  /** « Prendre la main » ou « Rendre la main » ; renvoie un message d'erreur, ou `null`. */
  onPrimary: (kind: "takeover" | "resume") => string | null;
  onStop: () => string | null;
  /** Renvoie `false` si la réponse n'est pas partie (ordinateur non relié). */
  onAnswer: (requestId: string, allow: boolean) => boolean;
}) {
  const uid = useId();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [logOpen, setLogOpen] = useState<boolean | null>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const stop = useRef<HTMLButtonElement>(null);
  const desktop = useSyncExternalStore(subscribeDesktop, isDesktop, () => true);
  const visible = useSyncExternalStore(subscribePageVisibility, pageVisible, () => true);

  // Le flux n'est demandé que vue affichée, page visible et navigateur en marche ; fermé ou caché : arrêt.
  const wanted = browserWatchWanted({ shown: shown && view.badge.live, pageVisible: visible });
  useEffect(() => {
    onWatchChange(wanted);
    return () => onWatchChange(false);
  }, [wanted, onWatchChange]);

  useEffect(() => {
    if (confirming) cancel.current?.focus();
  }, [confirming]);

  const stopDisabled = !view.controls.stop.enabled;
  if (stopDisabled && confirming) setConfirming(false);

  const closeConfirmation = () => {
    setConfirming(false);
    queueMicrotask(() => stop.current?.focus());
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    if (confirming) closeConfirmation();
    else if (fullscreen) setFullscreen(false);
  };

  const { approval } = view;
  return (
    <section
      aria-labelledby={`${uid}-title`}
      onKeyDown={onKeyDown}
      className={
        fullscreen
          ? "fixed inset-0 z-50 overflow-auto bg-white p-3"
          : "mx-0 mb-4 border-y border-[#E4E1DA] bg-[#FAF9F6] p-3 sm:mx-4 sm:rounded-2xl sm:border"
      }
    >
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h3 id={`${uid}-title`} className="text-sm font-bold">
          Navigateur de {name}
        </h3>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-bold ${
            view.badge.live ? "bg-[#FEE2E2] text-[#991B1B]" : "bg-[#EEECE6] text-[#3F3E52]"
          }`}
        >
          <span
            aria-hidden="true"
            className={`size-2 rounded-full ${view.badge.live ? "bg-red-600" : "bg-[#8E8EA0]"}`}
          />
          {view.badge.label}
        </span>
        <span className="rounded-full bg-[#EEF2FF] px-2.5 py-0.5 text-xs font-bold text-[#3730A3]">
          {view.isolatedLabel}
        </span>
        <button
          type="button"
          onClick={() => setFullscreen((value) => !value)}
          aria-pressed={fullscreen}
          className={`ml-auto min-h-11 rounded-xl px-3 text-sm font-bold text-[#4338CA] sm:hidden ${FOCUS_RING}`}
        >
          {fullscreen ? "Réduire" : "Plein écran"}
        </button>
      </div>
      {view.url && (
        <p className="mb-2 truncate rounded-lg bg-white px-3 py-1.5 font-mono text-xs text-[#3F3E52]">
          {view.url}
        </p>
      )}

      <BrowserCanvas frame={frame} alt={view.alt} />

      <p role="status" className="mt-2 text-sm font-bold">
        {view.stateLabel}
      </p>

      <div className="mt-2 flex flex-wrap gap-2">
        <button
          type="button"
          className={button}
          disabled={!view.controls.primary.enabled}
          onClick={() => setError(onPrimary(view.controls.primary.kind))}
        >
          {view.controls.primary.label}
        </button>
        <button
          ref={stop}
          type="button"
          className={dangerButton}
          disabled={stopDisabled}
          aria-expanded={confirming}
          onClick={() => {
            setError(null);
            setConfirming(true);
          }}
        >
          {view.controls.stop.label}
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      )}

      {confirming && (
        <div
          role="group"
          aria-labelledby={`${uid}-stop`}
          aria-describedby={`${uid}-stop-text`}
          className="mt-2 rounded-xl border border-red-200 bg-white p-3"
        >
          <p id={`${uid}-stop`} className="text-sm font-bold">
            {stopQuestion(name)}
          </p>
          <p id={`${uid}-stop-text`} className="mt-1 text-sm text-[#3F3E52]">
            {stopWarning}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              className={dangerButton}
              onClick={() => {
                setError(onStop());
                setConfirming(false);
              }}
            >
              {STOP_CONFIRM_LABEL}
            </button>
            <button ref={cancel} type="button" className={button} onClick={closeConfirmation}>
              {STOP_CANCEL_LABEL}
            </button>
          </div>
        </div>
      )}

      {approval && (
        <div
          role="group"
          aria-labelledby={`${uid}-approval`}
          className="mt-3 rounded-xl border-2 border-[#F59E0B] bg-[#FFFBEB] p-3"
        >
          <p id={`${uid}-approval`} role="alert" className="text-sm font-bold text-[#92400E]">
            {approval.headline}
          </p>
          <dl className="mt-2 space-y-1 text-sm">
            <div>
              <dt className="inline font-bold">Action : </dt>
              <dd className="inline break-words">{approval.action}</dd>
            </div>
            <div>
              <dt className="inline font-bold">Site : </dt>
              <dd className="inline break-words">{approval.site}</dd>
            </div>
            <div>
              <dt className="inline font-bold">Risque : </dt>
              <dd className="inline break-words">{approval.risk}</dd>
            </div>
          </dl>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              className={button}
              onClick={() => {
                if (!onAnswer(approval.requestId, false))
                  setError("Impossible de répondre : l'ordinateur n'est pas relié.");
              }}
            >
              {approval.denyLabel}
            </button>
            <button
              type="button"
              className={allowButton}
              onClick={() => {
                if (!onAnswer(approval.requestId, true))
                  setError("Impossible de répondre : l'ordinateur n'est pas relié.");
              }}
            >
              {approval.allowLabel}
            </button>
          </div>
        </div>
      )}

      {/* Journal replié sur mobile, ouvert sur grand écran (le choix de l'utilisateur l'emporte). */}
      <details
        open={logOpen ?? desktop}
        onToggle={(event) => setLogOpen(event.currentTarget.open)}
        className="mt-3"
      >
        <summary
          className={`min-h-11 cursor-pointer rounded-lg py-2 text-sm font-bold ${FOCUS_RING}`}
        >
          Journal des actions ({view.log.length})
        </summary>
        {view.log.length === 0 && (
          <p className="text-sm text-[#55546A]">Aucune action pour l’instant.</p>
        )}
        <ol aria-live="polite" aria-relevant="additions text" className="space-y-2">
          {view.log.map((line) => (
            <li
              key={line.id}
              aria-current={line.pending ? "step" : undefined}
              className={`flex gap-3 rounded-lg px-2 py-1.5 text-sm ${
                line.pending ? "bg-[#FEF3C7] ring-2 ring-[#F59E0B]" : ""
              }`}
            >
              <time className="w-[4.5rem] shrink-0 font-mono text-xs text-[#55546A]">
                {line.time}
              </time>
              <span className="min-w-0 flex-1 break-words">
                <span className="font-bold">{line.title}</span>
                <span className="ml-2 font-bold text-[#3F3E52]">{line.outcomeLabel}</span>
                {line.detail && (
                  <span className="block font-mono text-xs whitespace-pre-wrap text-[#55546A]">
                    {line.detail}
                  </span>
                )}
              </span>
            </li>
          ))}
        </ol>
      </details>
    </section>
  );
}
