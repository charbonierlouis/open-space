"use client";

import { useId, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { FLOATING_SURFACE, navTabClass } from "@/shared/ui/nav-tab";
import type { AccountMenuKey, AccountMenuView } from "./account-menu-view";

/**
 * Menu du compte : avatar (ou initiales) qui déplie l'identité, l'entreprise, les actions et la
 * mention « lien avec l'ordinateur propre à l'appareil ». Motif « divulgation » (bouton
 * `aria-expanded`, boutons ordinaires) : Échap referme et rend le focus au bouton ; sortir du menu
 * au clavier ou cliquer ailleurs le referme.
 */
export function AccountMenu({
  view,
  imageUrl,
  onPick,
  triggerRef,
  variant = "header",
}: {
  view: AccountMenuView;
  imageUrl: string | null;
  onPick: (key: AccountMenuKey) => void;
  /** Bouton du menu : l'appelant y rend le focus après une fenêtre ouverte depuis le menu. */
  triggerRef: RefObject<HTMLButtonElement | null>;
  /** `bar` : onglet de la barre du bas, le menu s'ouvre vers le haut. */
  variant?: "bar" | "header";
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const root = useRef<HTMLDivElement>(null);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape" && open) {
      event.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
    }
  };

  const avatar = (size: string) => (
    <span
      aria-hidden="true"
      style={imageUrl ? { backgroundImage: `url("${imageUrl}")` } : undefined}
      className={`flex shrink-0 items-center justify-center rounded-full bg-surface2 bg-cover bg-center font-bold text-accent ${size}`}
    >
      {imageUrl ? null : view.header.initials}
    </span>
  );

  return (
    <div
      ref={root}
      onKeyDown={onKeyDown}
      onBlur={(event) => {
        if (!root.current?.contains(event.relatedTarget as Node | null)) setOpen(false);
      }}
      className="relative"
    >
      <button
        ref={triggerRef}
        type="button"
        aria-label={view.triggerLabel}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        className={
          variant === "bar"
            ? navTabClass(open)
            : `flex size-12 items-center justify-center rounded-2xl hover:bg-surface2 ${FLOATING_SURFACE} ${FOCUS_RING}`
        }
      >
        {avatar(variant === "bar" ? "size-[22px] text-[9px]" : "size-9 text-xs")}
        {variant === "bar" && <span aria-hidden="true">Mon compte</span>}
      </button>
      {open && (
        <div
          id={panelId}
          role="region"
          tabIndex={-1}
          aria-label={view.triggerLabel}
          className={`absolute right-0 z-40 flex w-80 max-w-[calc(100vw-1.5rem)] flex-col gap-1 rounded-3xl p-2 text-left outline-none ${variant === "bar" ? "bottom-[calc(100%+0.75rem)]" : "top-[calc(100%+0.5rem)]"} ${FLOATING_SURFACE}`}
        >
          <div className="flex items-center gap-3 px-3 py-2">
            {avatar("size-9 text-xs")}
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-ink">{view.header.name}</p>
              <p className="truncate text-xs text-muted">{view.header.detail}</p>
            </div>
          </div>
          <p className="mx-1 rounded-xl bg-surface2 px-3 py-2 text-sm font-semibold text-ink">
            {view.companyLine}
          </p>
          {view.items.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => {
                setOpen(false);
                onPick(item.key);
              }}
              className={`min-h-11 rounded-xl px-3 py-2 text-left text-sm font-bold hover:bg-surface2 ${
                item.danger ? "text-danger" : "text-ink"
              } ${FOCUS_RING}`}
            >
              {item.label}
            </button>
          ))}
          <p className="px-3 pt-1 pb-2 text-xs text-muted">{view.deviceNote}</p>
        </div>
      )}
    </div>
  );
}
