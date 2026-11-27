"use client";

import {
  useEffect,
  useId,
  useRef,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { shouldCloseOnBackdrop } from "./backdrop-click";
import { CloseIcon } from "./icons";
import { trapTabKey } from "./trap-focus";
import { canRequestClose, closeButtonLabel } from "./modal-close";

export interface ModalWindowProps {
  title: string;
  subtitle: string;
  /** Pastille d'icône de l'en-tête (décorative). */
  icon: ReactNode;
  /** Classes de couleur de la pastille (fond et icône). */
  iconClassName: string;
  /** `wide` : fenêtre large (grille de cartes, plan) ; par défaut une colonne de 40 rem. */
  wide?: boolean;
  /**
   * `board` : fenêtre de travail (tableau des tâches) : plus large, hauteur fixe, et son contenu
   * remplit la place (il gère son propre défilement) ; une feuille quasi plein écran sous 640 px.
   */
  board?: boolean;
  /** Demande de fermeture : Échap, bouton Fermer, clic sur le fond. */
  onClose: () => void;
  /**
   * Raison qui empêche de fermer (opération en cours) : Fermer est désactivé et porte ce libellé,
   * Échap et le clic sur le fond sont ignorés.
   */
  closeBlockedReason?: string;
  /**
   * Région d'annonce vocale (`role="status"`) rendue dans la fenêtre : le reste de la page, donc
   * celle de l'en-tête, est inerte tant que la fenêtre est ouverte.
   */
  liveRegion?: ReactNode;
  children: ReactNode;
}

/**
 * Fenêtre modale accessible, basée sur l'élément natif `<dialog>` (`showModal`) : le reste de la
 * page est inerte, le focus initial entre dans la fenêtre, `aria-labelledby` nomme la fenêtre.
 * Échap (événement `cancel`), le bouton Fermer et le clic sur le fond (appui ET clic sur le fond,
 * pas dans la première fraction de seconde : `shouldCloseOnBackdrop`) appellent `onClose` ; la
 * fermeture native (événement `close`) resynchronise l'état de l'appelant ; la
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
  closeBlockedReason,
  liveRegion,
  wide = false,
  board = false,
  children,
}: ModalWindowProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const openedAt = useRef(0);
  const pressed = useRef<{ onBackdrop: boolean; at: number } | null>(null);
  // Évite la double demande de fermeture (clic sur le fond, puis événement natif `close`) et celle
  // que provoquerait notre propre `dialog.close()` au démontage.
  const closing = useRef(false);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    closing.current = false;
    openedAt.current = performance.now();
    if (!dialog.open) dialog.showModal();
    return () => {
      closing.current = true;
      if (dialog.open) dialog.close();
    };
  }, []);

  const requestClose = () => {
    if (!canRequestClose({ alreadyClosing: closing.current, blockedReason: closeBlockedReason })) {
      return;
    }
    closing.current = true;
    onClose();
  };

  const onBackdropPointerDown = (event: PointerEvent<HTMLDialogElement>) => {
    // Le contenu remplit le <dialog> : une cible égale au <dialog> est le fond (::backdrop).
    pressed.current = {
      onBackdrop: event.target === event.currentTarget,
      at: event.timeStamp,
    };
  };

  const onBackdropClick = (event: MouseEvent<HTMLDialogElement>) => {
    const press = pressed.current;
    pressed.current = null;
    const close = shouldCloseOnBackdrop({
      pressedOnBackdrop: press?.onBackdrop ?? false,
      pressedAt: press?.at ?? null,
      clickedOnBackdrop: event.target === event.currentTarget,
      openedAt: openedAt.current,
    });
    if (close) requestClose();
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        // L'état vit dans l'appelant : on empêche la fermeture native et on la lui demande.
        event.preventDefault();
        requestClose();
      }}
      onClose={() => {
        // Fermeture native (hors Échap, intercepté) ; ignorée si le <dialog> a été rouvert entre-temps
        // (double montage des effets en développement : `close` est émis en différé).
        const dialog = ref.current;
        if (dialog?.open) return;
        // Fermeture bloquée : la fenêtre se rouvre (l'état de React ne l'a pas fermée).
        if (closeBlockedReason !== undefined && !closing.current) dialog?.showModal();
        else requestClose();
      }}
      onPointerDown={onBackdropPointerDown}
      onClick={onBackdropClick}
      onKeyDown={trapTabKey}
      className={`m-auto ${board ? "h-[min(46rem,88dvh)] w-[min(76rem,calc(100vw-2rem))] max-sm:h-[94dvh]" : `max-h-[85dvh] ${wide ? "w-[min(64rem,calc(100vw-2rem))]" : "w-[min(40rem,calc(100vw-2rem))]"}`} overflow-hidden rounded-[28px] bg-white p-0 text-left text-[#1C1B22] shadow-[0_24px_64px_rgba(28,27,34,0.35)] backdrop:bg-[rgba(28,27,34,0.5)] max-sm:mt-auto max-sm:mb-0 max-sm:w-full max-sm:max-w-none max-sm:rounded-b-none motion-safe:max-sm:animate-sheet-up`}
    >
      <div className={`flex flex-col ${board ? "h-full" : "max-h-[85dvh]"}`}>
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
            <p className={`text-sm text-[#5B5A66] ${board ? "max-[819px]:hidden" : ""}`}>
              {subtitle}
            </p>
          </div>
          <button
            type="button"
            aria-label={closeButtonLabel(closeBlockedReason)}
            disabled={closeBlockedReason !== undefined}
            onClick={requestClose}
            className="flex size-11 shrink-0 items-center justify-center rounded-2xl text-[#5B5A66] focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] enabled:hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <CloseIcon />
          </button>
        </header>
        <div
          data-modal-scroll=""
          className={`min-h-0 flex-1 overscroll-contain px-6 pb-6 max-sm:px-5 ${board ? "flex flex-col overflow-hidden max-sm:pb-4" : "overflow-y-auto"}`}
        >
          {children}
        </div>
        {liveRegion}
      </div>
    </dialog>
  );
}
