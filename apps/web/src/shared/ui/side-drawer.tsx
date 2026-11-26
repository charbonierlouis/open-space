"use client";

import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { drawerModeSwitch, DRAWER_SHEET_QUERY, type DrawerMode } from "./drawer-layout";
import { CloseIcon } from "./icons";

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
 * Choix d'accessibilité : dès 820 px le tiroir est un dialogue **non modal** (`show()`), car la scène
 * doit rester visible **et utilisable** : pas d'inertie sur le reste de la page, pas de fond assombri,
 * pas de piège à focus (Tab sort naturellement du tiroir). Sous 820 px (là où la barre d'actions ne tient
 * plus à côté du tiroir, voir `drawer-layout.ts`) il devient une feuille plein écran **modale**
 * (`showModal()`) : elle couvre tout, le reste de la page est donc inerte et le focus reste dedans. Le
 * mode est choisi à l'ouverture, puis suit la largeur de la fenêtre (le dialogue est refermé et rouvert
 * dans l'autre mode, le focus est rendu à l'élément qui l'avait). Dans les deux cas : `role="dialog"` natif nommé par
 * `aria-label`, bouton Fermer (44 px), Échap ferme (touche écoutée dans le tiroir, `cancel` en mode
 * modal) sauf si un contrôle interne l'a déjà traitée (`preventDefault`, ex. annuler une confirmation).
 * Le tiroir n'est monté que lorsqu'il est ouvert ; le focus initial est donné par son contenu, et c'est
 * l'appelant qui rend le focus au déclencheur à la fermeture.
 */
export function SideDrawer({ id, label, onClose, liveRegion, children }: SideDrawerProps) {
  const ref = useRef<HTMLDialogElement>(null);
  // Évite la double demande de fermeture (Échap puis `cancel`, ou notre propre `close()` au démontage).
  const closing = useRef(false);
  // Bascule de mode en cours : la fermeture native qu'elle provoque n'est pas une demande de fermeture.
  const switching = useRef(false);

  // Avant les effets du contenu : le focus qu'il pose ensuite n'est pas écrasé par l'ouverture native.
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    closing.current = false;
    const query = window.matchMedia(DRAWER_SHEET_QUERY);
    let mode: DrawerMode = query.matches ? "sheet" : "side";
    const openIn = (wanted: DrawerMode) => {
      if (wanted === "sheet") dialog.showModal();
      else dialog.show();
    };
    if (!dialog.open) openIn(mode);

    // La fenêtre change de largeur tiroir ouvert : on passe dans l'autre mode sans perdre le focus.
    const onChange = () => {
      const next = drawerModeSwitch(mode, query.matches);
      if (next === null || !dialog.open) return;
      const active = document.activeElement;
      const focused = active instanceof HTMLElement && dialog.contains(active) ? active : null;
      switching.current = true;
      dialog.close();
      openIn(next);
      mode = next;
      if (focused?.isConnected) focused.focus();
      switching.current = false;
    };
    query.addEventListener("change", onChange);
    return () => {
      query.removeEventListener("change", onChange);
      closing.current = true;
      if (dialog.open) dialog.close();
    };
  }, []);

  const requestClose = () => {
    if (closing.current || switching.current) return;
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
      className="fixed top-[5rem] right-4 bottom-4 left-auto z-30 m-0 flex h-auto max-h-none w-[26rem] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-[28px] border-0 bg-white p-0 text-left text-[#1C1B22] shadow-[0_24px_64px_rgba(28,27,34,0.35)] motion-safe:animate-drawer-in drawer-sheet:inset-0 drawer-sheet:h-dvh drawer-sheet:w-full drawer-sheet:max-w-none drawer-sheet:rounded-none motion-safe:drawer-sheet:animate-sheet-up"
    >
      <button
        type="button"
        aria-label="Fermer"
        onClick={requestClose}
        className="absolute top-3 right-3 z-20 flex size-11 items-center justify-center rounded-2xl bg-white text-[#5B5A66] shadow-[0_1px_6px_rgba(28,27,34,0.25)] hover:bg-zinc-100 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
      >
        <CloseIcon />
      </button>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="mx-auto w-full max-w-xl">{children}</div>
      </div>
      {liveRegion}
    </dialog>
  );
}
