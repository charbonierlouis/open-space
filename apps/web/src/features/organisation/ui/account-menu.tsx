"use client";

import { useId, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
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
}: {
  view: AccountMenuView;
  imageUrl: string | null;
  onPick: (key: AccountMenuKey) => void;
  /** Bouton du menu : l'appelant y rend le focus après une fenêtre ouverte depuis le menu. */
  triggerRef: RefObject<HTMLButtonElement | null>;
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

  const avatar = (
    <span
      aria-hidden="true"
      style={imageUrl ? { backgroundImage: `url("${imageUrl}")` } : undefined}
      className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[#E0E7FF] bg-cover bg-center text-xs font-bold text-[#4338CA]"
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
        className={`flex size-12 items-center justify-center rounded-2xl bg-white shadow-[0_2px_12px_rgba(28,27,34,0.2)] hover:bg-zinc-50 ${FOCUS_RING}`}
      >
        {avatar}
      </button>
      {open && (
        <div
          id={panelId}
          role="region"
          tabIndex={-1}
          aria-label={view.triggerLabel}
          className="absolute top-[calc(100%+0.5rem)] right-0 z-40 flex w-80 max-w-[calc(100vw-1.5rem)] flex-col gap-1 rounded-3xl bg-white p-2 text-left shadow-[0_16px_48px_rgba(28,27,34,0.35)] outline-none"
        >
          <div className="flex items-center gap-3 px-3 py-2">
            {avatar}
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-[#1C1B22]">{view.header.name}</p>
              <p className="truncate text-xs text-[#5B5A66]">{view.header.detail}</p>
            </div>
          </div>
          <p className="mx-1 rounded-xl bg-zinc-100 px-3 py-2 text-sm font-semibold text-[#1C1B22]">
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
              className={`min-h-11 rounded-xl px-3 py-2 text-left text-sm font-bold hover:bg-zinc-100 ${
                item.danger ? "text-[#991B1B]" : "text-[#1C1B22]"
              } ${FOCUS_RING}`}
            >
              {item.label}
            </button>
          ))}
          <p className="px-3 pt-1 pb-2 text-xs text-[#5B5A66]">{view.deviceNote}</p>
        </div>
      )}
    </div>
  );
}
