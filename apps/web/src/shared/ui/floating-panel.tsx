"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { panelKeyDecision } from "./panel-keys";
import { placePopover, type PopoverAnchor } from "./popover-placement";

/**
 * Panneau flottant (menu, choix) posé près d'un point, dans la fenêtre modale en cours (il en reste
 * un enfant : le reste de la page est inerte). Il est ramené dans l'écran (`placePopover`), se ferme
 * par Échap (la fenêtre en dessous reste ouverte, même si le focus a quitté le panneau), par Tab pour un menu, ou par un clic à l'extérieur ; le focus retourne au déclencheur
 * (c'est l'affaire de l'appelant). Sous 640 px il devient une feuille collée en bas de l'écran.
 */
export function FloatingPanel({
  anchor,
  label,
  role = "dialog",
  onClose,
  children,
  className = "",
}: {
  anchor: PopoverAnchor;
  label: string;
  role?: "dialog" | "menu";
  onClose: () => void;
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  const closeRef = useRef(onClose);

  useEffect(() => {
    closeRef.current = onClose;
  });

  useLayoutEffect(() => {
    const panel = ref.current;
    if (!panel) return;
    const { width, height } = panel.getBoundingClientRect();
    setPosition(
      placePopover({
        anchor,
        size: { width, height },
        viewport: { width: window.innerWidth, height: window.innerHeight },
      }),
    );
  }, [anchor]);

  // Clic à l'extérieur : fermeture (sans rendre le focus : l'utilisateur a choisi autre chose).
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (ref.current && event.target instanceof Node && !ref.current.contains(event.target)) {
        closeRef.current();
      }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, []);

  // Clavier : écouté sur le document (capture) pour que Échap marche même si le focus a quitté le
  // panneau, sans fermer la fenêtre en dessous. Tab ferme un menu sans empêcher le focus d'avancer.
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      const decision = panelKeyDecision({ key: event.key, role });
      if (decision !== "close") return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
      }
      closeRef.current();
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [role]);

  return (
    <div
      ref={ref}
      role={role}
      aria-label={label}
      style={
        position
          ? { left: position.left, top: position.top }
          : { left: 0, top: 0, opacity: 0, pointerEvents: "none" }
      }
      className={`fixed z-50 max-h-[calc(100dvh-1rem)] overflow-y-auto rounded-2xl bg-white shadow-[0_12px_40px_rgba(28,27,34,0.3)] ring-1 ring-[#E6E3DC] max-sm:inset-x-2! max-sm:top-auto! max-sm:bottom-2 max-sm:w-auto! ${className}`}
    >
      {children}
    </div>
  );
}
