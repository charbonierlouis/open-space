"use client";

import { useEffect, useRef, type KeyboardEvent } from "react";
import { FloatingPanel } from "@/shared/ui/floating-panel";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { moveChoice } from "./task-assign-view";
import type { Anchor } from "./task-board-state";
import type { MenuItem, MenuKey } from "./task-menu-view";

/** Menu « plus d'actions » d'une carte : flèches haut / bas, Entrée, Échap ; le premier élément a le focus. */
export function TaskMenu({
  anchor,
  title,
  items,
  onPick,
  onClose,
}: {
  anchor: Anchor;
  title: string;
  items: readonly MenuItem[];
  onPick: (key: MenuKey) => void;
  onClose: () => void;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    refs.current[0]?.focus();
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = refs.current.findIndex((button) => button === document.activeElement);
    const next = moveChoice({ index: Math.max(index, 0), count: items.length, key: event.key });
    if (next === null) return;
    event.preventDefault();
    refs.current[next]?.focus();
  };

  return (
    <FloatingPanel
      anchor={anchor}
      role="menu"
      label={`Actions de « ${title} »`}
      onClose={onClose}
      className="w-64 p-1.5"
    >
      <div onKeyDown={onKeyDown} className="flex flex-col">
        {items.map((item, index) => (
          <button
            key={item.key}
            ref={(element) => {
              refs.current[index] = element;
            }}
            type="button"
            role="menuitem"
            onClick={() => onPick(item.key)}
            className={`min-h-11 rounded-xl px-3 py-2 text-left text-sm font-bold hover:bg-zinc-100 ${
              item.danger ? "text-[#991B1B]" : "text-[#1C1B22]"
            } ${FOCUS_RING}`}
          >
            {item.label}
          </button>
        ))}
      </div>
    </FloatingPanel>
  );
}
