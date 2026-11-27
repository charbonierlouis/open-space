"use client";

import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import { CloseIcon } from "./icons";
import { FOCUS_RING } from "./focus-ring";
import { trapTabKey } from "./trap-focus";

/**
 * Petite fenêtre modale posée sur une autre fenêtre (formulaire, résultat, confirmation), basée sur
 * le `<dialog>` natif : le reste est inerte, le focus entre dans la fenêtre, Échap et la croix
 * les ferment — et elles seules : la fenêtre en dessous reste ouverte. Les touches et les événements
 * natifs n'en sortent pas (sinon la fenêtre parente les prendrait pour les siens). `onClose` est
 * appelé une fois par fermeture ; le parent rend le focus au déclencheur.
 */
export function SubDialog({
  title,
  onClose,
  closeBlocked = false,
  initialFocus,
  children,
  width = "28rem",
}: {
  title: string;
  onClose: () => void;
  /** Une action est en cours : on ne ferme pas avant son résultat. */
  closeBlocked?: boolean;
  /** Sélecteur du contrôle qui reçoit le focus à l'ouverture (défaut : le premier champ ou bouton). */
  initialFocus?: string;
  children: ReactNode;
  width?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const closing = useRef(false);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    closing.current = false;
    if (!dialog.open) dialog.showModal();
    const target = initialFocus
      ? dialog.querySelector<HTMLElement>(initialFocus)
      : dialog.querySelector<HTMLElement>("input, textarea, select, [data-autofocus]");
    target?.focus();
    return () => {
      closing.current = true;
      if (dialog.open) dialog.close();
    };
  }, [initialFocus]);

  const requestClose = () => {
    if (closing.current || closeBlocked) return;
    closing.current = true;
    onClose();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDialogElement>) => {
    trapTabKey(event);
    event.stopPropagation();
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        requestClose();
      }}
      onClose={(event) => {
        event.stopPropagation();
        const dialog = ref.current;
        if (dialog?.open) return;
        if (closeBlocked && !closing.current) dialog?.showModal();
        else requestClose();
      }}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={onKeyDown}
      style={{ width: `min(${width}, calc(100vw - 2rem))` }}
      className="m-auto max-h-[90dvh] overflow-hidden rounded-[28px] bg-white p-0 text-left text-[#1C1B22] shadow-[0_24px_64px_rgba(28,27,34,0.35)] backdrop:bg-[rgba(28,27,34,0.5)] max-sm:mt-auto max-sm:mb-0 max-sm:w-full! max-sm:max-w-none max-sm:rounded-b-none motion-safe:max-sm:animate-sheet-up"
    >
      <div className="flex max-h-[90dvh] flex-col">
        <header className="flex shrink-0 items-start gap-3 px-6 pt-5 pb-3 max-sm:px-5">
          <h2 id={titleId} className="min-w-0 flex-1 pt-1.5 text-xl font-bold">
            {title}
          </h2>
          <button
            type="button"
            aria-label="Fermer"
            disabled={closeBlocked}
            onClick={requestClose}
            className={`flex size-11 shrink-0 items-center justify-center rounded-2xl bg-[#F5F3EF] text-[#1C1B22] enabled:hover:bg-zinc-200 disabled:opacity-50 ${FOCUS_RING}`}
          >
            <CloseIcon />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6 max-sm:px-5">{children}</div>
      </div>
    </dialog>
  );
}
