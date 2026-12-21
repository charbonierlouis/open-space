"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { trapTabKey } from "@/shared/ui/trap-focus";
import {
  INTERRUPT_CANCEL_LABEL,
  INTERRUPT_CONFIRM_LABEL,
  clockTime,
  interruptFocusTarget,
  interruptQuestion,
  interruptWarning,
  journalLine,
  type AgentLiveView,
} from "./agent-live-view";
import type { JournalEntry } from "../domain/activity-journal";

const buttonBase = "min-h-11 rounded-xl border px-4 text-sm font-bold " + FOCUS_RING;
const button = `${buttonBase} border-[#D9D6CE] bg-white text-[#1C1B22]`;
const dangerButton = `${buttonBase} border-red-200 bg-white text-red-700`;
const primaryButton = `${buttonBase} border-transparent bg-[#4F46E5] text-white`;
const confirmButton = `${buttonBase} border-transparent bg-red-600 text-white`;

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

  useEffect(() => {
    if (confirming) cancel.current?.focus();
  }, [confirming]);

  // La tâche s'est arrêtée entre-temps : plus rien à confirmer.
  const stillRunning = current !== null;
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
      <p className="mx-4 mb-3 text-sm">
        <span
          className={`inline-flex items-center gap-2 rounded-full px-3 py-1 font-bold ${
            view.status.live ? "bg-[#E3F6EC] text-[#0B6B3A]" : "bg-[#EEECE6] text-[#3F3E52]"
          }`}
        >
          <span
            aria-hidden="true"
            className={`size-2 rounded-full ${view.status.live ? "bg-[#12B76A]" : "bg-[#8E8EA0]"}`}
          />
          {view.status.label}
        </span>
      </p>

      {browser}

      {current && (
        <section
          aria-labelledby={`${uid}-current`}
          className="mx-4 mb-4 rounded-2xl border border-[#E4E1DA] bg-[#FAF9F6] p-4"
        >
          <p className="flex justify-between text-xs font-bold">
            <span className="tracking-wide text-[#0B6B3A] uppercase">En cours</span>
            <span className="font-normal text-[#55546A]">{current.since}</span>
          </p>
          <h3 id={`${uid}-current`} className="mt-1 text-base font-bold break-words">
            {current.title}
          </h3>
          {current.workflowStep && (
            <p className="mt-1 rounded-lg bg-[#EEF2FF] px-2.5 py-1.5 text-sm font-bold break-words text-[#3730A3]">
              {current.workflowStep}
            </p>
          )}
          <p className="mt-1 text-sm break-words whitespace-pre-line text-[#3F3E52]">
            {current.description}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={button} onClick={onViewTasks}>
              Voir dans les tâches
            </button>
            <button
              ref={trigger}
              type="button"
              className={dangerButton}
              onClick={() => {
                setError(null);
                setConfirming(true);
              }}
            >
              Interrompre
            </button>
          </div>
          {error && (
            <p role="alert" className="mt-2 text-sm text-red-700">
              {error}
            </p>
          )}
        </section>
      )}

      {view.free && (
        <>
          <section className="mx-4 mb-4 rounded-2xl border border-dashed border-[#C9C6BD] bg-[#FAF9F6] p-4">
            <h3 className="text-base font-bold">Aucune tâche en cours</h3>
            <p className="mt-1 text-sm text-[#3F3E52]">{view.free.message}</p>
            <button type="button" onClick={onAssignTask} className={`${primaryButton} mt-3`}>
              Lui confier une tâche
            </button>
          </section>
          {view.free.recent.length > 0 && (
            <section aria-labelledby={`${uid}-recent`} className="mx-4 mb-4">
              <h3 id={`${uid}-recent`} className="mb-2 text-sm font-bold">
                Dernières tâches
              </h3>
              <ul className="space-y-2">
                {view.free.recent.map((task) => (
                  <li
                    key={task.id}
                    className="flex justify-between gap-3 rounded-xl bg-[#F6F4EF] px-3 py-2 text-sm"
                  >
                    <span className="min-w-0 break-words">
                      <strong>{task.title}</strong> · {task.statusLabel}
                    </span>
                    <span className="shrink-0 text-[#55546A]">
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

      <section aria-labelledby={`${uid}-journal`} className="mx-4 mb-4">
        <h3
          id={`${uid}-journal`}
          ref={journalHeading}
          tabIndex={-1}
          className="mb-2 text-sm font-bold outline-none"
        >
          Ce que fait {name}
        </h3>
        {entries.length === 0 && <p className="text-sm text-[#55546A]">Rien pour l’instant.</p>}
        {/* Seules les nouvelles entrées sont annoncées (pas tout le journal à chaque ajout). */}
        <ol aria-live="polite" aria-relevant="additions" className="space-y-3">
          {[...entries].reverse().map((entry) => {
            const line = journalLine(entry);
            return (
              <li key={entry.id} className="flex gap-3 text-sm">
                <time className="w-12 shrink-0 text-[#55546A]">{clockTime(entry.at)}</time>
                <span className="min-w-0 flex-1 break-words">
                  <span className="font-bold">{line.title}</span>
                  {line.note && (
                    <span className="ml-2 rounded-full bg-[#EEF2FF] px-2 py-0.5 text-xs font-bold text-[#3730A3]">
                      {line.note}
                    </span>
                  )}
                  {line.outcomeLabel && (
                    <span className="ml-2 font-bold text-[#3F3E52]">{line.outcomeLabel}</span>
                  )}
                  {line.detail && (
                    <span className="block font-mono text-xs whitespace-pre-wrap text-[#55546A]">
                      {line.detail}
                    </span>
                  )}
                </span>
              </li>
            );
          })}
        </ol>
      </section>

      <p className="border-t border-[#E4E1DA] px-4 py-3 text-xs text-[#55546A]">{view.footer}</p>

      {confirming && current && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby={`${uid}-confirm`}
          aria-describedby={`${uid}-confirm-text`}
          onKeyDown={onKeyDown}
          className="fixed inset-x-0 bottom-0 z-50 mx-auto max-w-md rounded-t-3xl bg-white p-5 shadow-[0_-8px_32px_rgba(28,27,34,0.25)]"
        >
          <h3 id={`${uid}-confirm`} className="text-lg font-bold">
            {interruptQuestion(name)}
          </h3>
          <p id={`${uid}-confirm-text`} className="mt-2 text-sm text-[#3F3E52]">
            {interruptWarning(name, current.title)}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" onClick={confirm} className={confirmButton}>
              {INTERRUPT_CONFIRM_LABEL}
            </button>
            <button ref={cancel} type="button" onClick={close} className={button}>
              {INTERRUPT_CANCEL_LABEL}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
