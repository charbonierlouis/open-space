"use client";

import type { MouseEventHandler, Ref, RefObject } from "react";
import { ConnectionPill } from "@/features/bridge-connection/ui/connection-pill";
import { GearIcon } from "@/shared/ui/icons";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { FLOATING_SURFACE, navTabClass } from "@/shared/ui/nav-tab";
import { AccountMenuSlot } from "../auth/account-menu-slot";
import type { ActiveTab } from "./nav-tabs";

/**
 * « Ordinateur relié », « Réglages » et « Mon compte ». Un seul exemplaire est monté : dans la barre du
 * bas (`bar`, à partir de 1024 px) ou en haut à droite (`header`).
 */
export function SystemControls({
  variant,
  active,
  onOpenConnection,
  onOpenSettings,
  onOpenComputerSettings,
  pillRef,
  accountRef,
  announceConnection,
}: {
  variant: "bar" | "header";
  active: ActiveTab;
  onOpenConnection: MouseEventHandler<HTMLButtonElement>;
  onOpenSettings: MouseEventHandler<HTMLButtonElement>;
  /** « Ordinateur relié sur cet appareil : réglages » (menu du compte). */
  onOpenComputerSettings: () => void;
  pillRef?: Ref<HTMLButtonElement>;
  accountRef: RefObject<HTMLButtonElement | null>;
  announceConnection: boolean;
}) {
  const bar = variant === "bar";
  return (
    <div
      className={
        bar
          ? "ml-1.5 flex items-stretch border-l border-line pl-1.5"
          : "pointer-events-auto flex shrink-0 items-center gap-2"
      }
    >
      <ConnectionPill
        buttonRef={pillRef}
        onClick={onOpenConnection}
        announce={announceConnection}
        variant={variant}
        active={active === "computer"}
      />
      <div className={bar ? "w-[5rem]" : undefined}>
        <button
          type="button"
          aria-label="Réglages"
          aria-haspopup="dialog"
          aria-current={active === "settings" ? "true" : undefined}
          onClick={onOpenSettings}
          className={
            bar
              ? navTabClass(active === "settings")
              : `flex size-12 items-center justify-center rounded-2xl text-ink hover:bg-surface2 ${FLOATING_SURFACE} ${FOCUS_RING}`
          }
        >
          <GearIcon className={bar ? "size-[22px]" : undefined} />
          {bar && <span aria-hidden="true">Réglages</span>}
        </button>
      </div>
      <div className={bar ? "w-[5.25rem]" : undefined}>
        <AccountMenuSlot
          onOpenComputerSettings={onOpenComputerSettings}
          triggerRef={accountRef}
          variant={variant}
        />
      </div>
    </div>
  );
}
