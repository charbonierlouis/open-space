import type { Ref } from "react";
import type { PermissionRequest } from "../domain/session-events";
import { shortDetail, statusMessage } from "./permission-queue";
import { permissionView, type Requester } from "./permission-view";
import { FOCUS_RING } from "./permission-request-body";

export interface NotificationData {
  readonly request: PermissionRequest;
  readonly requester: Requester;
  readonly now: number;
}

/**
 * Zone de notification des demandes : le conteneur `role="status"` reste toujours monté (vide quand il
 * n'y a rien à dire), sinon les lecteurs d'écran n'annonceraient pas son contenu. Il porte soit
 * l'échec d'envoi d'une réponse (visible hors de la fenêtre, qui s'est démontée), soit la demande la
 * plus ancienne ; les boutons sont à côté, hors de la région annoncée.
 */
export function PermissionStatus({
  inline,
  notification,
  sendFailed,
  seeRef,
  onSee,
  onLater,
  onDismiss,
}: {
  /** Rendu dans le flux d'une fenêtre, et non en carte posée sur la page. */
  inline: boolean;
  notification: NotificationData | null;
  sendFailed: boolean;
  seeRef: Ref<HTMLButtonElement>;
  onSee: () => void;
  onLater: () => void;
  onDismiss: () => void;
}) {
  const visible = sendFailed || notification !== null;
  const view = notification && permissionView({ ...notification, index: 0, total: 1 });
  return (
    <div
      className={
        visible
          ? inline
            ? "mx-6 mb-3 rounded-2xl border border-line-strong bg-surface2 p-4 max-sm:mx-5"
            : "fixed top-[8.5rem] left-6 z-30 w-[min(22rem,calc(100vw-1.5rem))] rounded-3xl bg-surface p-4 shadow-[0_16px_40px_rgba(28,27,34,0.35)] motion-safe:animate-sheet-up max-sm:left-3"
          : "sr-only"
      }
    >
      <div role="status" aria-label="Demande d'un agent">
        {sendFailed ? (
          <p className="text-sm font-bold text-danger">{statusMessage(true, null)}</p>
        ) : (
          notification &&
          view && (
            <>
              <p className="font-bold">{notification.requester.name} lève la main ✋</p>
              <p className="text-sm text-muted">{view.action}</p>
              <p className="mt-1 truncate font-mono text-xs">{shortDetail(view.detail)}</p>
            </>
          )
        )}
      </div>
      {sendFailed ? (
        <div className="mt-3">
          <button
            type="button"
            onClick={onDismiss}
            className={`h-11 rounded-xl border border-line-strong px-4 text-sm font-bold hover:bg-surface2 ${FOCUS_RING}`}
          >
            Compris
          </button>
        </div>
      ) : (
        notification && (
          <div className="mt-3 flex gap-2">
            <button
              ref={seeRef}
              type="button"
              onClick={onSee}
              className={`h-11 flex-1 rounded-xl bg-accent px-4 text-sm font-bold text-on-accent hover:bg-accent-hover ${FOCUS_RING}`}
            >
              Voir la demande
            </button>
            <button
              type="button"
              onClick={onLater}
              className={`h-11 rounded-xl border border-line-strong px-4 text-sm font-bold hover:bg-surface2 ${FOCUS_RING}`}
            >
              Plus tard
            </button>
          </div>
        )
      )}
    </div>
  );
}
