"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { BUTTON } from "@/shared/ui/button";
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
import { alwaysAllowAndAnswer, type AlwaysAllowResult } from "./always-allow-flow";
import {
  trustConnectorAndAnswer,
  type ConnectorTrustOffer,
  type ConnectorTrustResult,
} from "./connector-trust-flow";
import type { AlwaysAllowOffer } from "./always-allow-view";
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
 * `host` : la notification et la pastille sont rendues dans cet élément (celui d'une fenêtre ouverte,
 * le reste de la page étant inerte) plutôt que sur la page.
 */
export function PermissionsLayer({
  blocked,
  host = null,
  permissions,
  answerPermission,
  requesterOf,
  renderAvatar,
  fallbackFocusRef,
  alwaysAllowOffer,
  alwaysAllow,
  connectorTrustOffer,
  trustConnector,
}: {
  blocked: boolean;
  host?: HTMLElement | null;
  permissions: readonly PermissionRequest[];
  answerPermission: (
    requestId: string,
    answer: { allow: boolean; message?: string; alwaysAllow?: true },
  ) => boolean;
  requesterOf: (agentId: string) => Requester;
  renderAvatar: (agentId: string) => ReactNode;
  /** Où rendre le focus si ni le déclencheur ni la pastille n'existent plus. */
  fallbackFocusRef: RefObject<HTMLElement | null>;
  /** Le droit que « Toujours autoriser » passerait en « Automatique » pour cette demande (#207), ou `null`. */
  alwaysAllowOffer?: (request: PermissionRequest) => AlwaysAllowOffer | null;
  /** Enregistre ce droit pour l'agent ; la réponse `allow` n'est envoyée qu'après son succès. */
  alwaysAllow?: (agentId: string, tool: string, skill?: string) => Promise<AlwaysAllowResult>;
  /** « Toujours autoriser ce connecteur » (#298) pour cette demande, ou `null` (version < 28, connecteur géré ou déjà autorisé). */
  connectorTrustOffer?: (request: PermissionRequest) => ConnectorTrustOffer | null;
  /** Demande l'autorisation automatique du connecteur (accord sur l'ordinateur) ; la réponse `allow` n'est envoyée qu'après son succès. */
  trustConnector?: (connector: string) => Promise<ConnectorTrustResult>;
}) {
  const now = useNow();
  const [later, setLater] = useState<ReadonlySet<string>>(new Set());
  const [open, setOpen] = useState<Focus | null>(null);
  const [note, setNote] = useState("");
  const [sendFailed, setSendFailed] = useState(false);
  // « Toujours autoriser » (#207) : enregistrement en cours, erreur laissée dans la fenêtre, et résultat
  // annoncé aux lecteurs d'écran (région hors de la fenêtre : elle survit à sa fermeture).
  const [granting, setGranting] = useState(false);
  // Accord local attendu (#298) : le bouton « Toujours autoriser ce connecteur » a été pressé.
  const [awaitingConsent, setAwaitingConsent] = useState(false);
  const [grantFailure, setGrantFailure] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const triggerRef = useRef<Trigger | null>(null);
  const notificationRef = useRef<HTMLButtonElement>(null);
  const pillRef = useRef<HTMLButtonElement>(null);

  const pending = useMemo(
    () => (now === 0 ? [] : permissions.filter((request) => request.expiresAt > now)),
    [permissions, now],
  );

  // La file à jour, lisible après un `await` (la fermeture de `grant` porte celle d'avant l'attente).
  const latestPending = useRef(pending);
  useEffect(() => {
    latestPending.current = pending;
  }, [pending]);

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
  // Dans une fenêtre, le repli est `host` : hors d'elle, rien ne peut recevoir le focus.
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
            : (host ?? fallbackFocusRef.current);
      target?.focus();
    }
    wasShown.current = shown;
  }, [shown, host, fallbackFocusRef]);

  const target = notificationTarget(pending, later);
  const show = (focus: Focus, from: Trigger | null = triggerRef.current) => {
    triggerRef.current = from;
    setNote("");
    setSendFailed(false);
    setGrantFailure(null);
    setOpen(focus);
  };

  const respond = (allow: boolean) => {
    if (!current || current.gone || granting) return;
    const id = current.request.requestId;
    const sent = answerPermission(id, answerFor(allow, note));
    setSendFailed(!sent);
    if (!sent) return;
    // La demande suivante est affichée sous son propre id : la fenêtre ne bascule jamais en silence.
    setNote("");
    setOpen(focusAfterAnswer(pending, id, current.index));
  };

  const offer = current && !current.gone ? (alwaysAllowOffer?.(current.request) ?? null) : null;

  const connectorOffer =
    current && !current.gone ? (connectorTrustOffer?.(current.request) ?? null) : null;

  const trustThisConnector = async () => {
    if (!current || current.gone || !connectorOffer || !trustConnector || granting) return;
    const { requestId } = current.request;
    setGranting(true);
    setAwaitingConsent(true);
    setGrantFailure(null);
    try {
      const outcome = await trustConnectorAndAnswer({
        offer: connectorOffer,
        trust: trustConnector,
        answer: () => answerPermission(requestId, { allow: true }),
        stillPending: () =>
          latestPending.current.some((request) => request.requestId === requestId),
      });
      if (outcome.status === "failed" || outcome.status === "not_sent") {
        setAnnouncement("");
        setGrantFailure(outcome.announcement);
        return;
      }
      setAnnouncement(outcome.announcement);
      if (outcome.status === "done") {
        setNote("");
        setOpen(focusAfterAnswer(latestPending.current, requestId, current.index));
      }
    } finally {
      setAwaitingConsent(false);
      setGranting(false);
    }
  };

  const grant = async () => {
    if (!current || current.gone || !offer || !alwaysAllow || granting) return;
    const { requestId, agentId, tool } = current.request;
    setGranting(true);
    setGrantFailure(null);
    try {
      const outcome = await alwaysAllowAndAnswer({
        offer,
        agentId,
        tool,
        alwaysAllow,
        answer: () => answerPermission(requestId, { allow: true, alwaysAllow: true }),
        // Relue après l'enregistrement : la demande a pu expirer ou être traitée ailleurs.
        stillPending: () =>
          latestPending.current.some((request) => request.requestId === requestId),
      });
      if (outcome.status === "failed" || outcome.status === "not_sent") {
        // Une seule annonce (échec, réponse non partie) : l'alerte de la fenêtre (`role="alert"`), pas aussi la région de statut.
        setAnnouncement("");
        setGrantFailure(outcome.announcement);
        return;
      }
      setAnnouncement(outcome.announcement);
      if (outcome.status === "done") {
        // Même suite qu'une réponse : la demande suivante, sous son propre id.
        setNote("");
        setOpen(focusAfterAnswer(latestPending.current, requestId, current.index));
      }
    } finally {
      setGranting(false);
    }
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

  const signals = (
    <>
      <p role="status" className="sr-only">
        {announcement}
      </p>
      <PermissionStatus
        inline={host !== null}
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
        <div
          className={
            host
              ? "flex justify-center px-6 pb-3"
              : "pointer-events-none fixed inset-x-0 top-[7.5rem] z-20 flex justify-center px-3 lg:top-[5.25rem]"
          }
        >
          <button
            ref={pillRef}
            type="button"
            onClick={() => show({ id: pending[0]!.requestId, index: 0 }, "pill")}
            className={`pointer-events-auto rounded-full bg-warning/10 px-4 py-2 text-sm font-bold text-warning shadow-[0_8px_24px_rgba(28,27,34,0.25)] ${FOCUS_RING}`}
          >
            {pending.length === 1
              ? "1 demande en attente"
              : `${pending.length} demandes en attente`}
          </button>
        </div>
      )}
    </>
  );

  return (
    <>
      {host ? createPortal(signals, host) : signals}
      {current && (
        <ModalWindow
          title={view ? view.headline : "Cette demande n'attend plus"}
          subtitle={view ? requesterText(view.who) : "Passez à la suivante"}
          icon={view ? renderAvatar(current.request.agentId) : <span aria-hidden="true">⏳</span>}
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
                  className={`size-11 rounded-xl text-lg enabled:hover:bg-surface2 disabled:opacity-40 ${FOCUS_RING}`}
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
                  className={`size-11 rounded-xl text-lg enabled:hover:bg-surface2 disabled:opacity-40 ${FOCUS_RING}`}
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
                  className={BUTTON.primary}
                >
                  Demande suivante
                </button>
              </div>
            )}
            {grantFailure && (
              <p role="alert" className="text-sm font-bold text-danger">
                {grantFailure}
              </p>
            )}
            {awaitingConsent && (
              <p role="status" className="text-sm font-bold text-warning">
                Confirmez sur votre ordinateur…
              </p>
            )}
            {connectorOffer && (
              <p id="connector-trust-hint" className="text-sm text-muted">
                {connectorOffer.hint}
              </p>
            )}
            {offer && (
              <p id="always-allow-hint" className="text-sm text-muted">
                {offer.hint}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
              <p className="text-sm text-muted">{view?.countdown ?? ""}</p>
              <div className="ml-auto flex flex-wrap justify-end gap-2 max-sm:w-full">
                <button
                  type="button"
                  disabled={!view || granting}
                  onClick={() => respond(false)}
                  className={`${BUTTON.danger} max-sm:flex-1`}
                >
                  Refuser
                </button>
                {connectorOffer && trustConnector && (
                  <button
                    type="button"
                    disabled={!view || granting}
                    aria-describedby="connector-trust-hint"
                    onClick={() => void trustThisConnector()}
                    className={`${BUTTON.secondary} max-sm:flex-1`}
                  >
                    {awaitingConsent ? "Accord en attente…" : connectorOffer.buttonLabel}
                  </button>
                )}
                {offer && alwaysAllow && (
                  <button
                    type="button"
                    disabled={!view || granting}
                    aria-describedby="always-allow-hint"
                    onClick={() => void grant()}
                    className={`${BUTTON.secondary} max-sm:flex-1`}
                  >
                    {granting && !awaitingConsent ? "Enregistrement…" : offer.buttonLabel}
                  </button>
                )}
                <button
                  type="button"
                  disabled={!view || granting}
                  onClick={() => respond(true)}
                  className={`${BUTTON.primary} max-sm:flex-1`}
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
