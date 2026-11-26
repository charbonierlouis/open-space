"use client";

import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { CloseIcon } from "./icons";

/** Sous cette largeur (px), le tiroir est une feuille plein écran, modale (même seuil que `sm` de Tailwind). */
const MOBILE_QUERY = "(max-width: 639px)";

export interface SideDrawerProps {
  /** Identifiant dans la page : cible de `aria-controls` du bouton qui l'ouvre. */
  id: string;
  /** Nom accessible du tiroir. */
  label: string;
  /** Demande de fermeture : Échap, bouton Fermer. */
  onClose: () => void;
  /** Région d'annonce vocale (`role="status"`) rendue dans le tiroir (sur mobile l'en-tête est inerte). */
  liveRegion?: ReactNode;
  children: ReactNode;
}

/**
 * Tiroir à droite, basé sur l'élément natif `<dialog>`.
 *
 * Choix d'accessibilité : dès 640 px le tiroir est un dialogue **non modal** (`show()`), car la scène
 * doit rester visible **et utilisable** : pas d'inertie sur le reste de la page, pas de fond assombri,
 * pas de piège à focus (Tab sort naturellement du tiroir). Sous 640 px il devient une feuille plein
 * écran **modale** (`showModal()`) : elle couvre tout, le reste de la page est donc inerte et le focus
 * reste dedans. Le mode est choisi à l'ouverture. Dans les deux cas : `role="dialog"` natif nommé par
 * `aria-label`, bouton Fermer (44 px), Échap ferme (touche écoutée dans le tiroir, `cancel` en mode
 * modal) sauf si un contrôle interne l'a déjà traitée (`preventDefault`, ex. annuler une confirmation).
 * Le tiroir n'est monté que lorsqu'il est ouvert ; le focus initial est donné par son contenu, et c'est
 * l'appelant qui rend le focus au déclencheur à la fermeture.
 */
export function SideDrawer({ id, label, onClose, liveRegion, children }: SideDrawerProps) {
  const ref = useRef<HTMLDialogElement>(null);
  // Évite la double demande de fermeture (Échap puis `cancel`, ou notre propre `close()` au démontage).
  const closing = useRef(false);

  // Avant les effets du contenu : le focus qu'il pose ensuite n'est pas écrasé par l'ouverture native.
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    closing.current = false;
    if (!dialog.open) {
      if (window.matchMedia(MOBILE_QUERY).matches) dialog.showModal();
      else dialog.show();
    }
    return () => {
      closing.current = true;
      if (dialog.open) dialog.close();
    };
  }, []);

  const requestClose = () => {
    if (closing.current) return;
    closing.current = true;
    onClose();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDialogElement>) => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    event.preventDefault();
    requestClose();
  };

  return (
    <dialog
      ref={ref}
      id={id}
      aria-label={label}
      onKeyDown={onKeyDown}
      onCancel={(event) => {
        // Mode modal : Échap déclenche `cancel` ; l'état vit dans l'appelant.
        event.preventDefault();
        requestClose();
      }}
      className="fixed top-[5rem] right-4 bottom-4 left-auto z-30 m-0 flex h-auto max-h-none w-[26rem] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-[28px] border-0 bg-white p-0 text-left text-[#1C1B22] shadow-[0_24px_64px_rgba(28,27,34,0.35)] motion-safe:animate-drawer-in max-sm:inset-0 max-sm:h-dvh max-sm:w-full max-sm:max-w-none max-sm:rounded-none motion-safe:max-sm:animate-sheet-up"
    >
      <button
        type="button"
        aria-label="Fermer"
        onClick={requestClose}
        className="absolute top-3 right-3 z-20 flex size-11 items-center justify-center rounded-2xl bg-white text-[#5B5A66] shadow-[0_1px_6px_rgba(28,27,34,0.25)] hover:bg-zinc-100 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
      >
        <CloseIcon />
      </button>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
      {liveRegion}
    </dialog>
  );
}
