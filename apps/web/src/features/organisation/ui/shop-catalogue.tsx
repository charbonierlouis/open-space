"use client";

import { useId } from "react";
import { chipClass } from "@/shared/ui/button";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { HandIcon, PlusIcon } from "@/shared/ui/icons";
import { RECRUITMENT_CATALOGUE, type RecruitmentProfile } from "../domain/recruitment-catalogue";
import { CapabilityList } from "./capability-list";
import type { DuplicationOffer } from "./duplicate-step-view";
import {
  PERMISSION_LEGEND,
  SAFETY_FOOTNOTE,
  SHOP_FILTERS,
  filterAnnouncement,
  shopCards,
  showCreateCard,
  splitSections,
  type ShopCard,
  type ShopFilter,
} from "./shop-view";

/**
 * Écran « 2 · Boutique » : filtres par métier, section « Mes agents » (tuile « Créer un agent » et
 * agents créés par vous) puis le catalogue. « Embaucher » ouvre l'étape « Où va travailler X ? ».
 */
export function ShopCatalogue({
  filter,
  onFilterChange,
  onHire,
  hireButtonId,
  customProfiles,
  hiredIds,
  customError,
  onRetryCustom,
  onCreate,
  createButtonId,
  duplications,
  onDuplicate,
  duplicateButtonId,
}: {
  /** Par profil embauché (#444) : de quoi proposer « Dupliquer ». */
  duplications: ReadonlyMap<string, DuplicationOffer>;
  onDuplicate: (profileId: string) => void;
  duplicateButtonId: (profileId: string) => string;
  /** Profils déjà embauchés (#300) : badge « Déjà embauché » et embauche désactivée. */
  hiredIds: ReadonlySet<string>;
  /** Profils créés par l'utilisateur (« Mes agents »). */
  customProfiles: readonly RecruitmentProfile[];
  /** Lecture de « Mes agents » en échec : message et « Réessayer » au lieu d'une liste vide muette. */
  customError: { readonly message: string; readonly retryLabel: string } | null;
  onRetryCustom: () => void;
  onCreate: () => void;
  /** Id de la tuile « Créer un agent » (le focus lui revient à la fermeture de la fenêtre). */
  createButtonId: string;
  /** Filtre courant : remonté dans la boutique pour survivre à l'aller-retour vers l'étape 2. */
  filter: ShopFilter;
  onFilterChange: (filter: ShopFilter) => void;
  onHire: (profileId: string) => void;
  /** Id du bouton « Embaucher » d'une carte (le focus lui revient depuis l'étape 2). */
  hireButtonId: (profileId: string) => string;
}) {
  const uid = useId();
  const cards = shopCards([...RECRUITMENT_CATALOGUE, ...customProfiles], hiredIds);
  const sections = splitSections(cards, filter);
  const shownCount = sections.mine.length + sections.catalogue.length;
  const showMine = showCreateCard(filter);
  const itemProps = {
    uid,
    hireButtonId,
    onHire,
    duplications,
    duplicateButtonId,
    onDuplicate,
  };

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
              className={chipClass(filter === item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <p className="flex items-center gap-1.5 text-sm text-muted max-sm:hidden">
          <HandIcon className="size-4 shrink-0 text-warning" />
          <span>{PERMISSION_LEGEND}</span>
        </p>
      </div>
      <p role="status" className="sr-only">
        {filterAnnouncement(shownCount)}
      </p>

      {showMine && (
        <section aria-labelledby={`${uid}-mine`} className="flex flex-col gap-2">
          <h3 id={`${uid}-mine`} className="text-base font-bold">
            Mes agents
          </h3>
          {customError && (
            <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-warning">
              <p>{customError.message}</p>
              <button
                type="button"
                onClick={onRetryCustom}
                className={`min-h-11 rounded-xl border border-line-strong px-4 py-2 text-sm font-bold text-ink hover:bg-surface2 ${FOCUS_RING}`}
              >
                {customError.retryLabel}
              </button>
            </div>
          )}
          <ul className={GRID}>
            <li>
              <button
                type="button"
                id={createButtonId}
                onClick={onCreate}
                className={`flex h-full min-h-[18rem] w-full flex-col items-center justify-center gap-2 rounded-xl border border-accent bg-surface2 p-4 text-center text-accent hover:bg-accent/10 max-sm:min-h-0 max-sm:flex-row max-sm:justify-start max-sm:gap-3 max-sm:rounded-2xl max-sm:p-3 max-sm:text-left ${FOCUS_RING}`}
              >
                <span
                  aria-hidden="true"
                  className="flex size-12 items-center justify-center rounded-full bg-accent/10 max-sm:size-11"
                >
                  <PlusIcon />
                </span>
                <span className="text-lg font-bold">Créer un agent</span>
                <span className="text-sm max-sm:hidden">Votre propre coéquipier</span>
              </button>
            </li>
            {sections.mine.map((card) => (
              <ShopCardItem key={card.id} card={card} {...itemProps} />
            ))}
          </ul>
        </section>
      )}
      {sections.catalogue.length > 0 && (
        <section aria-labelledby={`${uid}-catalogue`} className="flex flex-col gap-2">
          {showMine && (
            <h3 id={`${uid}-catalogue`} className="text-base font-bold">
              Le catalogue
            </h3>
          )}
          <ul className={GRID} aria-label={showMine ? undefined : "Le catalogue"}>
            {sections.catalogue.map((card) => (
              <ShopCardItem key={card.id} card={card} {...itemProps} />
            ))}
          </ul>
        </section>
      )}
      <p className="text-xs text-muted">{SAFETY_FOOTNOTE}</p>
    </div>
  );
}

const GRID = "grid grid-cols-1 gap-4 max-sm:gap-2 sm:grid-cols-2 lg:grid-cols-3";

function ShopCardItem({
  card,
  uid,
  hireButtonId,
  onHire,
  duplications,
  duplicateButtonId,
  onDuplicate,
}: {
  card: ShopCard;
  uid: string;
  hireButtonId: (profileId: string) => string;
  onHire: (profileId: string) => void;
  duplications: ReadonlyMap<string, DuplicationOffer>;
  duplicateButtonId: (profileId: string) => string;
  onDuplicate: (profileId: string) => void;
}) {
  const offer = card.hired ? duplications.get(card.id) : undefined;
  const hireButton = (
    // aria-disabled (et non disabled) : le bouton reste atteignable au clavier et sa raison est annoncée.
    <button
      type="button"
      id={hireButtonId(card.id)}
      aria-label={`Embaucher ${card.name}`}
      aria-disabled={card.hired || undefined}
      aria-describedby={card.hired ? `${uid}-${card.id}-hired` : undefined}
      onClick={() => {
        if (!card.hired) onHire(card.id);
      }}
      className={`min-h-11 rounded-xl px-4 py-2 text-sm font-bold ${FOCUS_RING} ${
        card.hired
          ? "cursor-not-allowed bg-line text-ink"
          : "bg-accent text-on-accent hover:bg-accent-hover"
      }`}
    >
      Embaucher<span className="max-sm:hidden"> {card.name}</span>
    </button>
  );
  return (
    <li>
      <article
        aria-labelledby={`${uid}-${card.id}`}
        className="flex h-full flex-col gap-3 rounded-xl border border-line bg-surface2 p-4 max-sm:grid max-sm:grid-cols-[auto_1fr_auto] max-sm:items-center max-sm:gap-x-3 max-sm:rounded-2xl max-sm:p-3"
      >
        <span
          aria-hidden="true"
          className="flex size-[52px] shrink-0 items-center justify-center rounded-full text-xl font-bold text-night max-sm:size-11"
          style={{ background: card.avatarBackground }}
        >
          {card.initial}
        </span>
        <div className="min-w-0 sm:-mt-1">
          {card.createdByUser && (
            <p className="mb-1 inline-block rounded-full bg-success/10 px-2 py-0.5 text-[11px] font-bold text-success">
              Créé par vous
            </p>
          )}
          {card.hired && (
            <p className="mb-1 ml-1 inline-block rounded-full bg-line px-2 py-0.5 text-[11px] font-bold text-ink first:ml-0">
              Déjà embauché
            </p>
          )}
          <h3 id={`${uid}-${card.id}`} className="text-[17px] font-bold">
            {card.name}
          </h3>
          <p className="text-[13px] break-words text-muted">{card.role}</p>
        </div>
        <p className="text-sm text-ink max-sm:hidden">{card.description}</p>
        <div className="flex flex-1 flex-col gap-1 max-sm:hidden">
          <CapabilityList sections={card.permissions} />
        </div>
        {card.hiredReason !== null && (
          <p id={`${uid}-${card.id}-hired`} className="sr-only">
            {card.hiredReason}
          </p>
        )}
        {offer ? (
          <div className="flex flex-col gap-2 max-sm:col-span-3">
            <div className="flex flex-col gap-2 max-sm:flex-row max-sm:*:flex-1">
              {hireButton}
              <button
                type="button"
                id={duplicateButtonId(card.id)}
                aria-label={`Dupliquer ${offer.sourceName}`}
                aria-disabled={offer.blockedReason !== null || undefined}
                aria-describedby={offer.blockedReason ? `${uid}-${card.id}-blocked` : undefined}
                onClick={() => {
                  if (offer.blockedReason === null) onDuplicate(card.id);
                }}
                className={`min-h-11 rounded-xl border px-4 py-2 text-sm font-bold ${FOCUS_RING} ${
                  offer.blockedReason === null
                    ? "border-accent text-accent hover:bg-accent/10"
                    : "cursor-not-allowed border-line-strong text-muted"
                }`}
              >
                Dupliquer<span className="max-sm:hidden"> {offer.sourceName}</span>
              </button>
            </div>
            {offer.blockedReason !== null && (
              <p id={`${uid}-${card.id}-blocked`} className="text-sm text-warning">
                {offer.blockedReason}
              </p>
            )}
          </div>
        ) : (
          hireButton
        )}
      </article>
    </li>
  );
}
