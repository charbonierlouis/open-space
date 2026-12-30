"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { BUTTON } from "@/shared/ui/button";
import { PauseIcon } from "@/shared/ui/icons";
import { trapTabKey } from "@/shared/ui/trap-focus";
import {
  clockTime,
  interruptFocusTarget,
  interruptTexts,
  journalLine,
  type AgentLiveView,
} from "./agent-live-view";
import type { JournalEntry } from "../domain/activity-journal";

const button = BUTTON.secondary;
const dangerButton = BUTTON.danger;
const primaryButton = BUTTON.primary;
const confirmButton = BUTTON.danger;

/**
 * Onglet « En direct » d'un agent : statut, tâche en cours (ou « Libre » et dernières tâches),
 * journal « Ce que fait X » (le plus récent en haut) et pied « Aujourd'hui ». Présentation seule :
 * les données et les actions viennent de la composition.
 */
export function AgentLivePanel({
  name,
  view,
  entries,
  onViewTasks,
  onAssignTask,
  onInterrupt,
  browser,
  composer,
}: {
  name: string;
  view: AgentLiveView;
  /** Journal de la plus ancienne à la plus récente entrée. */
  entries: readonly JournalEntry[];
  onViewTasks: () => void;
  onAssignTask: () => void;
  /** Renvoie un message d'erreur à afficher, ou `null` quand l'arrêt est demandé. */
  onInterrupt: () => string | null;
  /** Vue en direct du navigateur de l'agent (#121), quand il en pilote un. */
  browser?: ReactNode;
  /** Champ « Écrire à… » (#421), sous le journal. */
  composer?: ReactNode;
}) {
  const uid = useId();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const journalHeading = useRef<HTMLHeadingElement>(null);
  // Une interruption vient d'être confirmée : si la carte disparaît ensuite, le focus va au titre.
  const restoreFocus = useRef(false);
  const { current } = view;
  const paused = current?.phase === "paused";
  const texts = interruptTexts(name, current?.title ?? "", paused);

  useEffect(() => {
    if (confirming) cancel.current?.focus();
  }, [confirming]);

  // La session s'est arrêtée entre-temps : plus rien à confirmer.
  const stillRunning = current?.interruptible === true;
  if (!stillRunning && confirming) setConfirming(false);
  useEffect(() => {
    if (stillRunning || !restoreFocus.current) return;
    restoreFocus.current = false;
    journalHeading.current?.focus();
  }, [stillRunning]);

  const close = () => {
    setConfirming(false);
    queueMicrotask(() => trigger.current?.focus());
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    trapTabKey(event);
    if (event.key !== "Escape") return;
    event.stopPropagation();
    close();
  };
  const confirm = () => {
    setError(onInterrupt());
    setConfirming(false);
    const target = interruptFocusTarget(trigger.current !== null);
    restoreFocus.current = true;
    queueMicrotask(() => (target === "trigger" ? trigger : journalHeading).current?.focus());
  };

  return (
    <div className="flex flex-col">
      <p className="mx-6 mb-3 text-sm max-sm:mx-5">
        <span
          className={`inline-flex items-center gap-2 rounded-full px-3 py-1 font-bold ${
            view.status.live
              ? "bg-success/10 text-success"
              : view.status.paused
                ? "bg-warning/10 text-warning"
                : "bg-surface2 text-ink"
          }`}
        >
          {view.status.paused ? (
            <PauseIcon className="size-4" />
          ) : (
            <span
              aria-hidden="true"
              className={`size-2 rounded-full ${view.status.live ? "bg-success" : "bg-line-strong"}`}
            />
          )}
          {view.status.label}
        </span>
      </p>

      {browser}

      {current && (
        <section
          aria-labelledby={`${uid}-current`}
          className="mx-6 mb-4 rounded-xl border border-line bg-surface2 p-4 max-sm:mx-5"
        >
          <p className="flex justify-between text-xs font-bold">
            <span className={`tracking-wide uppercase ${paused ? "text-warning" : "text-success"}`}>
              {paused ? "En pause" : "En cours"}
            </span>
            <span className="font-normal text-muted">{current.since}</span>
          </p>
          <h3 id={`${uid}-current`} className="mt-1 text-base font-bold break-words">
            {current.title}
          </h3>
          {current.workflowStep && (
            <p className="mt-1 rounded-lg bg-accent/10 px-2.5 py-1.5 text-sm font-bold break-words text-accent">
              {current.workflowStep}
            </p>
          )}
          <p className="mt-1 text-sm break-words whitespace-pre-line text-ink">
            {current.description}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={button} onClick={onViewTasks}>
              Voir dans les tâches
            </button>
            {current.interruptible && (
              <button
                ref={trigger}
                type="button"
                className={dangerButton}
                onClick={() => {
                  setError(null);
                  setConfirming(true);
                }}
              >
                {texts.trigger}
              </button>
            )}
          </div>
          {error && (
            <p role="alert" className="mt-2 text-sm text-danger">
              {error}
            </p>
          )}
        </section>
      )}

      {view.free && (
        <>
          <section className="mx-6 mb-4 rounded-xl border border-line bg-surface2 p-4 max-sm:mx-5">
            <h3 className="text-base font-bold">Aucune tâche en cours</h3>
            <p className="mt-1 text-sm text-ink">{view.free.message}</p>
            <button type="button" onClick={onAssignTask} className={`${primaryButton} mt-3`}>
              Lui confier une tâche
            </button>
          </section>
          {view.free.recent.length > 0 && (
            <section aria-labelledby={`${uid}-recent`} className="mx-6 mb-4 max-sm:mx-5">
              <h3 id={`${uid}-recent`} className="mb-2 text-sm font-bold">
                Dernières tâches
              </h3>
              <ul className="space-y-2">
                {view.free.recent.map((task) => (
                  <li
                    key={task.id}
                    className="flex justify-between gap-3 rounded-xl bg-surface2 px-3 py-2 text-sm"
                  >
                    <span className="min-w-0 break-words">
                      <strong>{task.title}</strong> · {task.statusLabel}
                    </span>
                    <span className="shrink-0 text-muted">
                      {task.time}
                      {task.duration ? ` · ${task.duration}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      <section aria-labelledby={`${uid}-journal`} className="mx-6 mb-4 max-sm:mx-5">
        <h3
          id={`${uid}-journal`}
          ref={journalHeading}
          tabIndex={-1}
          className="mb-2 text-sm font-bold outline-none"
        >
          Ce que fait {name}
        </h3>
        {entries.length === 0 && <p className="text-sm text-muted">Rien pour l’instant.</p>}
        {/* Seules les nouvelles entrées sont annoncées (pas tout le journal à chaque ajout). */}
        <ol
          aria-live="polite"
          aria-relevant="additions"
          className="space-y-3 rounded-xl border border-line bg-night p-3"
        >
          {[...entries].reverse().map((entry) => {
            const line = journalLine(entry);
            return (
              <li key={entry.id} className="flex gap-3 text-sm">
                <time className="w-12 shrink-0 text-muted">{clockTime(entry.at)}</time>
                <span className="min-w-0 flex-1 break-words">
                  <span className="font-bold">{line.title}</span>
                  {line.note && (
                    <span className="ml-2 rounded-full bg-accent/10 px-2 py-0.5 text-xs font-bold text-accent">
                      {line.note}
                    </span>
                  )}
                  {line.outcomeLabel && (
                    <span className="ml-2 font-bold text-ink">{line.outcomeLabel}</span>
                  )}
                  {line.detail && (
                    <span
                      className={`block whitespace-pre-wrap ${
                        line.kind === "user_message" ? "text-ink" : "font-mono text-xs text-muted"
                      }`}
                    >
                      {line.detail}
                    </span>
                  )}
                </span>
              </li>
            );
          })}
        </ol>
      </section>

      {composer}

      <p className="border-t border-line px-6 py-3 text-xs text-muted max-sm:px-5">{view.footer}</p>

      {confirming && current && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby={`${uid}-confirm`}
          aria-describedby={`${uid}-confirm-text`}
          onKeyDown={onKeyDown}
          className="fixed inset-x-0 bottom-0 z-50 mx-auto max-w-md rounded-t-3xl bg-surface p-5 shadow-[0_-8px_32px_rgba(28,27,34,0.25)]"
        >
          <h3 id={`${uid}-confirm`} className="text-lg font-bold">
            {texts.question}
          </h3>
          <p id={`${uid}-confirm-text`} className="mt-2 text-sm text-ink">
            {texts.warning}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" onClick={confirm} className={confirmButton}>
              {texts.confirm}
            </button>
            <button ref={cancel} type="button" onClick={close} className={button}>
              {texts.cancel}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
