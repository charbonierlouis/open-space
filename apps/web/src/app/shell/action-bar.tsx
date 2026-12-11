"use client";

import type { MouseEventHandler, ReactNode, Ref } from "react";
import { TEAM_DRAWER_ID } from "./open-panel";
import {
  ChatIcon,
  ClipboardIcon,
  DeskIcon,
  ShopIcon,
  TeamIcon,
  WorkflowIcon,
} from "@/shared/ui/icons";
import { messagesButtonLabel, unreadBadge } from "@/features/organisation/ui/ceo-chat-view";
import { CEO_CHAT_WINDOW_ID } from "@/features/organisation/ui/ceo-chat-window";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] focus-visible:ring-2 focus-visible:ring-white";

function ActionButton({
  label,
  iconClassName,
  icon,
  onClick,
  buttonRef,
  drawer,
  badge,
  ariaLabel,
  className = "",
}: {
  label: string;
  iconClassName: string;
  icon: ReactNode;
  onClick?: MouseEventHandler<HTMLButtonElement>;
  buttonRef?: Ref<HTMLButtonElement>;
  /** Ouvre un tiroir : `aria-expanded` / `aria-controls` au lieu de `aria-haspopup="dialog"`. */
  drawer?: { id: string; open: boolean };
  /** Pastille de notification (non-lus) ; `ariaLabel` porte alors le nombre exact pour la voix. */
  badge?: string;
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <button
      ref={buttonRef}
      type="button"
      aria-haspopup={drawer ? undefined : "dialog"}
      aria-expanded={drawer?.open}
      aria-controls={drawer?.id}
      aria-label={ariaLabel}
      onClick={onClick}
      className={`${className} relative flex min-h-11 w-24 flex-col items-center gap-1.5 rounded-[20px] p-1.5 text-[13px] font-bold text-[#1C1B22] hover:bg-zinc-100 ${focus} max-sm:w-[4.25rem] max-sm:p-1 max-sm:text-xs max-xs:w-[3.75rem] max-xs:gap-1 max-xs:p-0.5 max-xs:text-[11px]`}
    >
      <span
        aria-hidden="true"
        className={`relative flex size-14 items-center justify-center rounded-[18px] max-xs:size-12 ${iconClassName}`}
      >
        {icon}
        {badge && (
          <span className="absolute -top-1 -right-1 flex min-w-5 items-center justify-center rounded-full bg-[#B91C1C] px-1 text-[11px] leading-5 font-bold text-white ring-2 ring-white">
            {badge}
          </span>
        )}
      </span>
      <span>{label}</span>
    </button>
  );
}

/**
 * Barre d'actions flottante : Boutique, Bureaux, Équipe (sous 640 px seulement : en haut de l'écran le
 * résumé « N agents » n'a plus la place), Tâches, Workflows (dès 640 px).
 */
export function ActionBar({
  onOpenShop,
  onOpenOffices,
  onOpenTasks,
  onOpenWorkflows,
  onOpenTeam,
  teamOpen,
  onOpenMessages,
  messagesOpen,
  unreadCount,
  officesRef,
  tasksRef,
  messagesRef,
  centerX,
}: {
  /** Bouton « Équipe » (mobile) : ouvre le tiroir « Mon équipe ». */
  onOpenTeam: MouseEventHandler<HTMLButtonElement>;
  teamOpen: boolean;
  /** Bouton « Messages » : ouvre (ou referme) la discussion avec le CEO (#126). */
  onOpenMessages: MouseEventHandler<HTMLButtonElement>;
  messagesOpen: boolean;
  /** Réponses du CEO pas encore lues : pastille du bouton « Messages ». */
  unreadCount: number;
  messagesRef?: Ref<HTMLButtonElement>;
  /** Tiroir latéral ouvert : abscisse (px) du centre de la barre, au milieu de l'espace libre à sa gauche. */
  centerX?: number;
  /** Bouton Bureaux : repli du focus quand le déclencheur d'une fenêtre a disparu. */
  officesRef?: Ref<HTMLButtonElement>;
  /** Bouton « Tâches » : repli du focus des demandes d'autorisation. */
  tasksRef?: Ref<HTMLButtonElement>;
  onOpenShop: MouseEventHandler<HTMLButtonElement>;
  onOpenOffices: MouseEventHandler<HTMLButtonElement>;
  onOpenTasks: MouseEventHandler<HTMLButtonElement>;
  /** Bouton « Workflows » (dès 640 px) ; en dessous, la barre est pleine : « Mes workflows » est dans le menu du compte. */
  onOpenWorkflows: MouseEventHandler<HTMLButtonElement>;
}) {
  return (
    <nav
      aria-label="Actions"
      style={centerX === undefined ? undefined : { left: centerX }}
      className="fixed bottom-6 left-1/2 z-20 flex -translate-x-1/2 gap-1 rounded-[28px] bg-white p-2 shadow-[0_8px_32px_rgba(28,27,34,0.3)] max-sm:gap-0.5 max-sm:p-1 max-xs:gap-0"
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
        buttonRef={tasksRef}
        iconClassName="bg-[#CCFBF1] text-[#0F766E]"
        icon={<ClipboardIcon className="size-7" />}
        onClick={onOpenTasks}
      />
      <ActionButton
        label="Workflows"
        iconClassName="bg-[#EDE9FE] text-[#6D28D9]"
        icon={<WorkflowIcon className="size-7" />}
        onClick={onOpenWorkflows}
        className="max-sm:hidden"
      />
      <ActionButton
        label="Messages"
        ariaLabel={messagesButtonLabel(unreadCount)}
        badge={unreadBadge(unreadCount).text}
        buttonRef={messagesRef}
        iconClassName="bg-[#DBEAFE] text-[#1D4ED8]"
        icon={<ChatIcon className="size-7" />}
        onClick={onOpenMessages}
        drawer={{ id: CEO_CHAT_WINDOW_ID, open: messagesOpen }}
      />
    </nav>
  );
}
