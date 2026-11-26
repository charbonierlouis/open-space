"use client";

import type { MouseEventHandler, ReactNode, Ref } from "react";
import { TEAM_DRAWER_ID } from "./open-panel";
import { ClipboardIcon, DeskIcon, ShopIcon, TeamIcon } from "@/shared/ui/icons";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] focus-visible:ring-2 focus-visible:ring-white";

function ActionButton({
  label,
  iconClassName,
  icon,
  onClick,
  buttonRef,
  soon = false,
  drawer,
  className = "",
}: {
  label: string;
  iconClassName: string;
  icon: ReactNode;
  onClick?: MouseEventHandler<HTMLButtonElement>;
  buttonRef?: Ref<HTMLButtonElement>;
  soon?: boolean;
  /** Ouvre un tiroir : `aria-expanded` / `aria-controls` au lieu de `aria-haspopup="dialog"`. */
  drawer?: { id: string; open: boolean };
  className?: string;
}) {
  return (
    <button
      ref={buttonRef}
      type="button"
      disabled={soon}
      aria-haspopup={soon || drawer ? undefined : "dialog"}
      aria-expanded={drawer?.open}
      aria-controls={drawer?.id}
      onClick={onClick}
      className={`${className} relative flex min-h-11 w-24 flex-col items-center gap-1.5 rounded-[20px] p-1.5 text-[13px] font-bold text-[#1C1B22] enabled:hover:bg-zinc-100 disabled:cursor-not-allowed ${focus} max-sm:w-[5.25rem]`}
    >
      <span
        aria-hidden="true"
        className={`flex size-14 items-center justify-center rounded-[18px] ${iconClassName} ${soon ? "opacity-60" : ""}`}
      >
        {icon}
      </span>
      <span className={soon ? "text-[#5B5A66]" : ""}>{label}</span>
      {soon && (
        <span className="absolute top-0 right-1 rounded-full bg-[#1C1B22] px-2 py-0.5 text-[11px] font-bold text-white">
          Bientôt
        </span>
      )}
    </button>
  );
}

/**
 * Barre d'actions flottante : Boutique, Bureaux, Équipe (sous 640 px seulement : en haut de l'écran le
 * résumé « N agents » n'a plus la place), Tâches (en attente de #10).
 */
export function ActionBar({
  onOpenShop,
  onOpenOffices,
  onOpenTeam,
  teamOpen,
  officesRef,
  centerX,
}: {
  /** Bouton « Équipe » (mobile) : ouvre le tiroir « Mon équipe ». */
  onOpenTeam: MouseEventHandler<HTMLButtonElement>;
  teamOpen: boolean;
  /** Tiroir latéral ouvert : abscisse (px) du centre de la barre, au milieu de l'espace libre à sa gauche. */
  centerX?: number;
  /** Bouton Bureaux : repli du focus quand le déclencheur d'une fenêtre a disparu. */
  officesRef?: Ref<HTMLButtonElement>;
  onOpenShop: MouseEventHandler<HTMLButtonElement>;
  onOpenOffices: MouseEventHandler<HTMLButtonElement>;
}) {
  return (
    <nav
      aria-label="Actions"
      style={centerX === undefined ? undefined : { left: centerX }}
      className="fixed bottom-6 left-1/2 z-20 flex -translate-x-1/2 gap-1 rounded-[28px] bg-white p-2 shadow-[0_8px_32px_rgba(28,27,34,0.3)]"
    >
      <ActionButton
        label="Boutique"
        iconClassName="bg-[#FEF3C7] text-[#B45309]"
        icon={<ShopIcon className="size-7" />}
        onClick={onOpenShop}
      />
      <ActionButton
        label="Bureaux"
        iconClassName="bg-[#E0E7FF] text-[#4338CA]"
        icon={<DeskIcon className="size-7" />}
        onClick={onOpenOffices}
        buttonRef={officesRef}
      />
      <ActionButton
        label="Équipe"
        iconClassName="bg-[#FCE7F3] text-[#BE185D]"
        icon={<TeamIcon className="size-7" />}
        onClick={onOpenTeam}
        drawer={{ id: TEAM_DRAWER_ID, open: teamOpen }}
        className="sm:hidden"
      />
      <ActionButton
        label="Tâches"
        iconClassName="bg-[#CCFBF1] text-[#0F766E]"
        icon={<ClipboardIcon className="size-7" />}
        soon
      />
    </nav>
  );
}
