"use client";

import { useId } from "react";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { HandIcon, PlusIcon } from "@/shared/ui/icons";
import { RECRUITMENT_CATALOGUE } from "../domain/recruitment-catalogue";
import { CapabilityList } from "./capability-list";
import {
  PERMISSION_LEGEND,
  SAFETY_FOOTNOTE,
  SHOP_FILTERS,
  filterAnnouncement,
  filterCards,
  shopCards,
  showCreateCard,
  type ShopFilter,
} from "./shop-view";

const CARDS = shopCards(RECRUITMENT_CATALOGUE);

/**
 * Écran « 2 · Boutique » : filtres par métier, grille de cartes d'agents et carte « Créer mon agent »
 * (désactivée jusqu'à #13). « Embaucher » ouvre l'étape « Où va travailler X ? ».
 */
export function ShopCatalogue({
  filter,
  onFilterChange,
  onHire,
  hireButtonId,
}: {
  /** Filtre courant : remonté dans la boutique pour survivre à l'aller-retour vers l'étape 2. */
  filter: ShopFilter;
  onFilterChange: (filter: ShopFilter) => void;
  onHire: (profileId: string) => void;
  /** Id du bouton « Embaucher » d'une carte (le focus lui revient depuis l'étape 2). */
  hireButtonId: (profileId: string) => string;
}) {
  const uid = useId();
  const shown = filterCards(CARDS, filter);

  return (
    <div className="flex flex-col gap-4 text-left">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div
          role="group"
          aria-label="Filtrer par métier"
          className="-mx-1 flex min-w-0 gap-2 overflow-x-auto px-1 py-1 max-sm:max-w-full"
        >
          {SHOP_FILTERS.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={filter === item.id}
              onClick={() => onFilterChange(item.id)}
              className={`min-h-11 shrink-0 rounded-full px-4 py-2 text-sm font-bold ${FOCUS_RING} ${
                filter === item.id
                  ? "bg-[#4F46E5] text-white"
                  : "bg-[#EEF2FF] text-[#4338CA] hover:bg-[#E0E7FF]"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
        <p className="flex items-center gap-1.5 text-sm text-[#5B5A66] max-sm:hidden">
          <HandIcon className="size-4 shrink-0 text-[#B45309]" />
          <span>{PERMISSION_LEGEND}</span>
        </p>
      </div>
      <p role="status" className="sr-only">
        {filterAnnouncement(shown.length)}
      </p>

      <ul className="grid grid-cols-1 gap-4 max-sm:gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {shown.map((card) => (
          <li key={card.id}>
            <article
              aria-labelledby={`${uid}-${card.id}`}
              className="flex h-full flex-col gap-3 rounded-[22px] bg-white p-5 shadow-[0_0_0_1px_#E4E4EB] max-sm:grid max-sm:grid-cols-[auto_1fr_auto] max-sm:items-center max-sm:gap-x-3 max-sm:rounded-2xl max-sm:p-3"
            >
              <span
                aria-hidden="true"
                className="flex size-[52px] shrink-0 items-center justify-center rounded-full text-xl font-bold text-[#1C1B22] max-sm:size-11"
                style={{ background: card.avatarBackground }}
              >
                {card.initial}
              </span>
              <div className="min-w-0 sm:-mt-1">
                <h3 id={`${uid}-${card.id}`} className="text-[17px] font-bold">
                  {card.name}
                </h3>
                <p className="text-[13px] text-[#5B5A66]">{card.jobTitle}</p>
              </div>
              <p className="text-sm text-[#3F3E4A] max-sm:hidden">{card.description}</p>
              <div className="flex flex-1 flex-col gap-1 max-sm:hidden">
                <p className="text-xs font-bold tracking-wide text-[#5B5A66] uppercase">
                  {card.capabilitiesTitle}
                </p>
                <CapabilityList capabilities={card.capabilities} label={card.capabilitiesTitle} />
              </div>
              <button
                type="button"
                id={hireButtonId(card.id)}
                aria-label={`Embaucher ${card.name}`}
                onClick={() => onHire(card.id)}
                className={`min-h-11 rounded-2xl bg-[#4F46E5] px-4 py-2 text-sm font-bold text-white hover:bg-[#4338CA] ${FOCUS_RING}`}
              >
                Embaucher<span className="max-sm:hidden"> {card.name}</span>
              </button>
            </article>
          </li>
        ))}
        {showCreateCard(filter) && (
          <li>
            <button
              type="button"
              disabled
              className="flex h-full min-h-[18rem] w-full flex-col items-center justify-center gap-2 rounded-[22px] border-2 border-dashed border-[#B8B8C6] p-4 text-center text-[#5B5A66] disabled:cursor-not-allowed max-sm:min-h-0 max-sm:flex-row max-sm:justify-start max-sm:gap-3 max-sm:rounded-2xl max-sm:p-3 max-sm:text-left"
            >
              <span
                aria-hidden="true"
                className="flex size-12 items-center justify-center rounded-2xl bg-zinc-100 max-sm:size-11"
              >
                <PlusIcon />
              </span>
              <span className="text-lg font-bold">Créer mon agent</span>
              <span className="rounded-full bg-zinc-100 px-3 py-1 text-xs font-bold">Bientôt</span>
            </button>
          </li>
        )}
      </ul>
      <p className="text-xs text-[#5B5A66]">{SAFETY_FOOTNOTE}</p>
    </div>
  );
}
