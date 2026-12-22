"use client";

import type { MouseEventHandler, ReactNode, Ref } from "react";
import {
  BuildingIcon,
  ChatIcon,
  ClipboardIcon,
  FolderIcon,
  ShopIcon,
  TeamIcon,
  ToolsIcon,
  WorkflowIcon,
} from "@/shared/ui/icons";
import { FLOATING_SURFACE, navTabClass } from "@/shared/ui/nav-tab";
import { messagesButtonLabel, unreadBadge } from "@/features/organisation/ui/ceo-chat-view";
import { CEO_CHAT_WINDOW_ID } from "@/features/organisation/ui/ceo-chat-window";
import { NAV_TABS, tabBadge, teamTabLabel, type ActiveTab, type NavTabId } from "./nav-tabs";

const ICONS: Readonly<Record<NavTabId, ReactNode>> = {
  team: <TeamIcon className="size-[22px]" />,
  tasks: <ClipboardIcon className="size-[22px]" />,
  messages: <ChatIcon className="size-[22px]" />,
  offices: <BuildingIcon className="size-[22px]" />,
  shop: <ShopIcon className="size-[22px]" />,
  workflows: <WorkflowIcon className="size-[22px]" />,
  deliverables: <FolderIcon className="size-[22px]" />,
  tools: <ToolsIcon className="size-[22px]" />,
};

/**
 * Barre d'onglets du bas : les huit rubriques, sur deux rangées sous 1024 px. Au-delà, elle porte aussi
 * « Ordinateur relié », « Réglages » et « Mon compte » (`system`), après un séparateur.
 */
export function ActionBar({
  active,
  onOpen,
  onOpenMessages,
  messagesOpen,
  unreadCount,
  agentCount,
  officesRef,
  tasksRef,
  messagesRef,
  system,
}: {
  active: ActiveTab;
  onOpen: (tab: Exclude<NavTabId, "messages">) => MouseEventHandler<HTMLButtonElement>;
  /** « Messages » : ouvre (ou referme) la discussion avec le CEO (#126). */
  onOpenMessages: MouseEventHandler<HTMLButtonElement>;
  messagesOpen: boolean;
  /** Réponses du CEO pas encore lues : pastille du bouton « Messages ». */
  unreadCount: number;
  agentCount: number;
  /** « Bureaux » : repli du focus quand le déclencheur d'une fenêtre a disparu. */
  officesRef?: Ref<HTMLButtonElement>;
  /** « Tâches » : repli du focus des demandes d'autorisation. */
  tasksRef?: Ref<HTMLButtonElement>;
  messagesRef?: Ref<HTMLButtonElement>;
  system?: ReactNode;
}) {
  const badges: Partial<Record<NavTabId, string>> = {
    team: tabBadge(agentCount),
    messages: unreadBadge(unreadCount).text,
  };
  const names: Partial<Record<NavTabId, string>> = {
    team: teamTabLabel(agentCount),
    messages: messagesButtonLabel(unreadCount),
  };
  const refs: Partial<Record<NavTabId, Ref<HTMLButtonElement>>> = {
    offices: officesRef,
    tasks: tasksRef,
    messages: messagesRef,
  };
  return (
    <nav
      aria-label="Actions"
      className={`fixed inset-x-3 bottom-3 z-20 mx-auto flex max-w-xl rounded-3xl p-1.5 lg:bottom-5 lg:w-max lg:max-w-[calc(100vw-1.5rem)] ${FLOATING_SURFACE}`}
    >
      <ul className="grid flex-1 grid-cols-4 lg:flex">
        {NAV_TABS.map(({ id, label }) => (
          <li key={id} className="min-w-0 lg:w-[5rem]">
            <button
              ref={refs[id]}
              type="button"
              aria-label={names[id]}
              aria-haspopup={id === "messages" ? undefined : "dialog"}
              aria-expanded={id === "messages" ? messagesOpen : undefined}
              aria-controls={id === "messages" ? CEO_CHAT_WINDOW_ID : undefined}
              aria-current={active === id ? "true" : undefined}
              onClick={id === "messages" ? onOpenMessages : onOpen(id)}
              className={navTabClass(active === id)}
            >
              <span aria-hidden="true" className="relative">
                {ICONS[id]}
                {badges[id] && (
                  <span className="absolute -top-1.5 left-3 flex min-w-5 items-center justify-center rounded-full bg-warning px-1 text-[11px] leading-[18px] font-bold text-on-warning">
                    {badges[id]}
                  </span>
                )}
              </span>
              <span>{label}</span>
            </button>
          </li>
        ))}
      </ul>
      {system}
    </nav>
  );
}
