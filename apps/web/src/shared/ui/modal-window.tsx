"use client";

import {
  useEffect,
  useId,
  useRef,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { CloseIcon } from "./icons";
import { wrapFocusIndex } from "./focus-wrap";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface ModalWindowProps {
  title: string;
  subtitle: string;
  /** Pastille d'icône de l'en-tête (décorative). */
  icon: ReactNode;
  /** Classes de couleur de la pastille (fond et icône). */
  iconClassName: string;
  /** Demande de fermeture : Échap, bouton Fermer, clic sur le fond. */
  onClose: () => void;
  children: ReactNode;
}

/**
 * Fenêtre modale accessible, basée sur l'élément natif `<dialog>` (`showModal`) : le reste de la
 * page est inerte, le focus initial entre dans la fenêtre, `aria-labelledby` nomme la fenêtre.
 * Échap (événement `cancel`), le bouton Fermer et le clic sur le fond appellent `onClose` ; la
 * fenêtre est montée seulement quand elle est ouverte, et c'est l'appelant qui rend le focus au
 * déclencheur. Le focus est en plus piégé (Tab / Maj+Tab bouclent) pour ne pas dépendre du
 * navigateur. Sous 640 px : feuille qui monte du bas.
 */
export function ModalWindow({
  title,
  subtitle,
  icon,
  iconClassName,
  onClose,
  children,
}: ModalWindowProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, []);

  const onBackdropClick = (event: MouseEvent<HTMLDialogElement>) => {
    // Le contenu remplit le <dialog> : une cible égale au <dialog> est le fond (::backdrop).
    if (event.target === event.currentTarget) onClose();
  };

  const trapFocus = (event: KeyboardEvent<HTMLDialogElement>) => {
    if (event.key !== "Tab") return;
    const items = [...event.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
      (el) => el.offsetParent !== null || el === document.activeElement,
    );
    const target = wrapFocusIndex({
      count: items.length,
      current: items.indexOf(document.activeElement as HTMLElement),
      backwards: event.shiftKey,
    });
    if (target === null) return;
    event.preventDefault();
    items[target]?.focus();
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        // L'état vit dans l'appelant : on empêche la fermeture native et on la lui demande.
        event.preventDefault();
        onClose();
      }}
      onClick={onBackdropClick}
      onKeyDown={trapFocus}
      className="m-auto max-h-[85vh] w-[min(40rem,calc(100vw-2rem))] overflow-hidden rounded-[28px] bg-white p-0 text-left text-[#1C1B22] shadow-[0_24px_64px_rgba(28,27,34,0.35)] backdrop:bg-[rgba(28,27,34,0.5)] max-sm:mt-auto max-sm:mb-0 max-sm:w-full max-sm:max-w-none max-sm:rounded-b-none motion-safe:max-sm:animate-sheet-up"
    >
      <div className="flex max-h-[85vh] flex-col">
        <span
          aria-hidden="true"
          className="mx-auto mt-2 hidden h-1.5 w-10 shrink-0 rounded-full bg-zinc-300 max-sm:block"
        />
        <header className="flex shrink-0 items-start gap-4 px-6 pt-5 pb-4 max-sm:px-5">
          <span
            aria-hidden="true"
            className={`flex size-12 shrink-0 items-center justify-center rounded-2xl ${iconClassName}`}
          >
            {icon}
          </span>
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="text-2xl font-bold">
              {title}
            </h2>
            <p className="text-sm text-[#5B5A66]">{subtitle}</p>
          </div>
          <button
            type="button"
            aria-label="Fermer"
            onClick={onClose}
            className="flex size-11 shrink-0 items-center justify-center rounded-2xl text-[#5B5A66] hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
          >
            <CloseIcon />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6 max-sm:px-5">{children}</div>
      </div>
    </dialog>
  );
}
