"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { ModalWindow } from "@/shared/ui/modal-window";
import type { PermissionRequest } from "../domain/session-events";
import {
  advanceFromGone,
  answerFor,
  focusAfterAnswer,
  focusReturn,
  notificationTarget,
  pruneLater,
  stepFocus,
  syncFocus,
  type Focus,
} from "./permission-queue";
import { permissionView, type Requester } from "./permission-view";
import { FOCUS_RING, RequestBody } from "./permission-request-body";
import { PermissionStatus } from "./permission-status";

function useNow(): number {
  const [now, setNow] = useState(0);
  useEffect(() => {
    // `Date.now()` n'est lu qu'ici, jamais pendant le rendu (Next 16 : valeur instable).
    const first = setTimeout(() => setNow(Date.now()), 0);
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, []);
  return now;
}

function requesterText(who: Requester): string {
  return [who.name, who.role, who.officeName].filter((part) => part !== "").join(" · ");
}

type Trigger = "notification" | "pill";

/**
 * Demandes d'autorisation des agents : notification (la plus ancienne), pastille sous la barre du
 * haut, et fenêtre de détail. Fermer ou Échap ne répond pas : la demande reste en attente.
 * `blocked` : une fenêtre modale est ouverte, on n'empile rien par-dessus. Les agents et les bureaux
 * viennent de l'appelant (`requesterOf`, `renderAvatar`) : aucun import d'un autre contexte.
 */
export function PermissionsLayer({
  blocked,
  permissions,
  answerPermission,
  requesterOf,
  renderAvatar,
  fallbackFocusRef,
}: {
  blocked: boolean;
  permissions: readonly PermissionRequest[];
  answerPermission: (requestId: string, answer: { allow: boolean; message?: string }) => boolean;
  requesterOf: (agentId: string) => Requester;
  renderAvatar: (agentId: string) => ReactNode;
  /** Où rendre le focus si ni le déclencheur ni la pastille n'existent plus. */
  fallbackFocusRef: RefObject<HTMLElement | null>;
}) {
  const now = useNow();
  const [later, setLater] = useState<ReadonlySet<string>>(new Set());
  const [open, setOpen] = useState<Focus | null>(null);
  const [note, setNote] = useState("");
  const [sendFailed, setSendFailed] = useState(false);
  const triggerRef = useRef<Trigger | null>(null);
  const notificationRef = useRef<HTMLButtonElement>(null);
  const pillRef = useRef<HTMLButtonElement>(null);

  const pending = useMemo(
    () => (now === 0 ? [] : permissions.filter((request) => request.expiresAt > now)),
    [permissions, now],
  );

  // Ajustements pendant le rendu (sinon une nouvelle demande rouvrirait la fenêtre) : la fenêtre se
  // vide quand une autre fenêtre passe devant ou quand plus rien n'attend, et suit la file.
  const synced = open && !blocked ? syncFocus(pending, open) : null;
  if (open && synced === null) setOpen(null);
  else if (open && synced && (synced.index !== open.index || synced.gone !== open.gone)) {
    setOpen(synced);
  }
  const keptLater = pruneLater(later, pending);
  if (keptLater !== later) setLater(keptLater);

  const current = synced
    ? { request: pending[synced.index]!, index: synced.index, gone: synced.gone === true }
    : null;
  const shown = current !== null;

  // À la fermeture de la fenêtre (Fermer, Échap, file vide, autre fenêtre), le focus revient au
  // déclencheur, sinon à la pastille, sinon au bouton « Tâches ».
  const wasShown = useRef(false);
  useEffect(() => {
    if (wasShown.current && !shown) {
      const where = focusReturn(triggerRef.current, {
        notification: notificationRef.current !== null,
        pill: pillRef.current !== null,
      });
      const target =
        where === "notification"
          ? notificationRef.current
          : where === "pill"
            ? pillRef.current
            : fallbackFocusRef.current;
      target?.focus();
    }
    wasShown.current = shown;
  }, [shown, fallbackFocusRef]);

  const target = notificationTarget(pending, later);
  const show = (focus: Focus, from: Trigger | null = triggerRef.current) => {
    triggerRef.current = from;
    setNote("");
    setSendFailed(false);
    setOpen(focus);
  };

  const respond = (allow: boolean) => {
    if (!current || current.gone) return;
    const id = current.request.requestId;
    const sent = answerPermission(id, answerFor(allow, note));
    setSendFailed(!sent);
    if (!sent) return;
    // La demande suivante est affichée sous son propre id : la fenêtre ne bascule jamais en silence.
    setNote("");
    setOpen(focusAfterAnswer(pending, id, current.index));
  };

  const view =
    current && !current.gone
      ? permissionView({
          request: current.request,
          requester: requesterOf(current.request.agentId),
          now,
          index: current.index,
          total: pending.length,
        })
      : null;
  const waiting = !blocked && !shown;

  return (
    <>
      <PermissionStatus
        notification={
          waiting && target
            ? { request: target, requester: requesterOf(target.agentId), now }
            : null
        }
        sendFailed={sendFailed && !blocked}
        seeRef={notificationRef}
        onSee={() =>
          target && show({ id: target.requestId, index: pending.indexOf(target) }, "notification")
        }
        onLater={() => setLater(new Set(pending.map((request) => request.requestId)))}
        onDismiss={() => setSendFailed(false)}
      />
      {waiting && pending.length > 0 && (
        <div className="pointer-events-none fixed inset-x-0 top-[5.25rem] z-20 flex justify-center px-3">
          <button
            ref={pillRef}
            type="button"
            onClick={() => show({ id: pending[0]!.requestId, index: 0 }, "pill")}
            className={`pointer-events-auto rounded-full bg-[#FEF3C7] px-4 py-2 text-sm font-bold text-[#92400E] shadow-[0_8px_24px_rgba(28,27,34,0.25)] ${FOCUS_RING}`}
          >
            {pending.length === 1
              ? "1 demande en attente"
              : `${pending.length} demandes en attente`}
          </button>
        </div>
      )}
      {current && (
        <ModalWindow
          title={view ? view.headline : "Cette demande n'attend plus"}
          subtitle={view ? requesterText(view.who) : "Passez à la suivante"}
          icon={view ? renderAvatar(current.request.agentId) : <span aria-hidden="true">⏳</span>}
          iconClassName="bg-transparent"
          onClose={() => setOpen(null)}
        >
          <div className="space-y-4">
            {view && pending.length > 1 && (
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  aria-label="Demande précédente"
                  disabled={current.index === 0}
                  onClick={() => show(stepFocus(pending, current.index, -1))}
                  className={`size-11 rounded-2xl text-lg enabled:hover:bg-zinc-100 disabled:opacity-40 ${FOCUS_RING}`}
                >
                  ‹
                </button>
                <p className="text-sm font-bold" aria-live="polite">
                  {view.position}
                </p>
                <button
                  type="button"
                  aria-label="Demande suivante"
                  disabled={current.index === pending.length - 1}
                  onClick={() => show(stepFocus(pending, current.index, 1))}
                  className={`size-11 rounded-2xl text-lg enabled:hover:bg-zinc-100 disabled:opacity-40 ${FOCUS_RING}`}
                >
                  ›
                </button>
              </div>
            )}
            {view ? (
              <RequestBody
                key={current.request.requestId}
                view={view}
                note={note}
                onNote={setNote}
              />
            ) : (
              <div className="space-y-3">
                <p role="alert" className="text-sm font-bold">
                  Cette demande a expiré ou a été traitée ailleurs.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    const next = advanceFromGone(pending, open!);
                    if (next) show(next);
                    else setOpen(null);
                  }}
                  className={`h-11 rounded-2xl bg-[#4F46E5] px-4 text-sm font-bold text-white hover:bg-[#4338CA] ${FOCUS_RING}`}
                >
                  Demande suivante
                </button>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-200 pt-4">
              <p className="text-sm text-[#5B5A66]">{view?.countdown ?? ""}</p>
              <div className="flex gap-3 max-sm:w-full">
                <button
                  type="button"
                  disabled={!view}
                  onClick={() => respond(false)}
                  className={`h-12 rounded-2xl border border-zinc-300 px-6 font-bold text-[#B91C1C] enabled:hover:bg-zinc-50 disabled:opacity-40 max-sm:flex-1 ${FOCUS_RING}`}
                >
                  Refuser
                </button>
                <button
                  type="button"
                  disabled={!view}
                  onClick={() => respond(true)}
                  className={`h-12 rounded-2xl bg-[#4F46E5] px-6 font-bold text-white enabled:hover:bg-[#4338CA] disabled:opacity-40 max-sm:flex-1 ${FOCUS_RING}`}
                >
                  Autoriser
                </button>
              </div>
            </div>
          </div>
        </ModalWindow>
      )}
    </>
  );
}
