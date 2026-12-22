"use client";

import { useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import { chipClass } from "@/shared/ui/button";
import { nextTabIndex } from "./agent-live-view";

export interface AgentTab {
  readonly id: string;
  readonly label: string;
  readonly panel: ReactNode;
}

/**
 * Onglets accessibles (modèle ARIA « tabs ») : flèches gauche et droite, Début et Fin. Tous les
 * panneaux restent montés (le masqué est `hidden`) pour ne rien perdre de leur état (saisie d'une fiche).
 */
export function AgentTabs({
  tabs,
  selected,
  onSelect,
}: {
  tabs: readonly AgentTab[];
  selected: string;
  onSelect: (id: string) => void;
}) {
  const uid = useId();
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const current = Math.max(
    0,
    tabs.findIndex((tab) => tab.id === selected),
  );

  const onKeyDown = (event: KeyboardEvent) => {
    const next = nextTabIndex(current, event.key, tabs.length);
    if (next === null) return;
    event.preventDefault();
    const tab = tabs[next];
    if (!tab) return;
    onSelect(tab.id);
    buttons.current[next]?.focus();
  };

  return (
    <>
      <div
        role="tablist"
        aria-label="Vue de l'agent"
        className="mx-6 mb-3 flex flex-wrap gap-2 max-sm:mx-5"
        onKeyDown={onKeyDown}
      >
        {tabs.map((tab, index) => (
          <button
            key={tab.id}
            ref={(element) => {
              buttons.current[index] = element;
            }}
            type="button"
            role="tab"
            id={`${uid}-tab-${tab.id}`}
            aria-selected={index === current}
            aria-controls={`${uid}-panel-${tab.id}`}
            tabIndex={index === current ? 0 : -1}
            onClick={() => onSelect(tab.id)}
            className={chipClass(index === current)}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {tabs.map((tab, index) => (
        <div
          key={tab.id}
          role="tabpanel"
          id={`${uid}-panel-${tab.id}`}
          aria-labelledby={`${uid}-tab-${tab.id}`}
          hidden={index !== current}
        >
          {tab.panel}
        </div>
      ))}
    </>
  );
}
