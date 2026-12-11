"use client";

import { useId } from "react";
import type { Id } from "@open-space/shared/domain";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { ChevronRightIcon, PlusIcon } from "@/shared/ui/icons";
import { useOrganisation } from "./organisation-provider";
import { UNAVAILABLE_DETAIL, UNAVAILABLE_TITLE } from "./organisation-view";
import type { TeamFocusRegistry } from "./team-focus";
import {
  groupEmptyMessage,
  PERMISSIONS_BADGE_PREFIX,
  UNRESTRICTED_BADGE,
  officeFilterChoices,
  searchEscape,
  teamEmptyMessage,
  teamGroups,
  type TeamFilter,
  type TeamRowView,
} from "./team-list-view";

const field =
  "min-h-11 w-full rounded-xl border border-[#8E8EA0] bg-white px-3 py-2 text-sm text-[#1C1B22] " +
  FOCUS_RING;

/**
 * Liste « Mon équipe » : agents groupés par bureau (« Studio Web · 3 / 6 postes »), recherche par prénom
 * ou métier, filtre par bureau, une ligne-bouton par agent (qui ouvre sa fiche) et « Embaucher un
 * agent » (la Boutique). `notice` : message qui suit un renvoi ou la disparition d'un agent (affiché
 * ici, annoncé par la région vocale du panneau).
 */
export function TeamList({
  filter,
  onFilterChange,
  notice,
  onOpenAgent,
  onHire,
  registry,
}: {
  filter: TeamFilter;
  onFilterChange: (filter: TeamFilter) => void;
  notice: string | null;
  onOpenAgent: (agent: TeamRowView) => void;
  onHire: () => void;
  registry: TeamFocusRegistry;
}) {
  const { status, offices, agentsByOffice, reload } = useOrganisation();
  const uid = useId();
  const total = offices.reduce((sum, office) => sum + (agentsByOffice[office.id]?.length ?? 0), 0);
  const groups = teamGroups(offices, agentsByOffice, filter);
  const shown = groups.reduce((sum, group) => sum + group.rows.length, 0);
  const empty = teamEmptyMessage(filter, total, shown);

  return (
    <section
      aria-labelledby={`${uid}-title`}
      className="flex flex-col gap-4 px-6 pt-5 pb-6 max-sm:px-5"
    >
      <header className="pr-12">
        <h2
          id={`${uid}-title`}
          ref={(element) => registry.listHeading(element)}
          tabIndex={-1}
          className="text-2xl font-bold outline-none"
        >
          Mon équipe
        </h2>
        <p className="text-sm text-[#5B5A66]">
          {status === "ready"
            ? `${total} agent${total > 1 ? "s" : ""} dans ${offices.length} bureau${offices.length > 1 ? "x" : ""}`
            : "Vos agents, par bureau."}
        </p>
      </header>

      <button
        type="button"
        disabled={status !== "ready"}
        onClick={onHire}
        className={`flex min-h-11 items-center justify-center gap-2 rounded-2xl bg-[#4F46E5] px-4 py-2 text-sm font-bold text-white hover:bg-[#4338CA] disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`}
      >
        <PlusIcon className="size-4" />
        Embaucher un agent
      </button>

      {/* Le texte est annoncé par la région vocale de `TeamPanel` (toujours montée) : pas de doublon. */}
      {notice && (
        <p
          aria-hidden="true"
          className="rounded-xl bg-[#ECFDF5] px-3 py-2 text-sm font-medium text-[#065F46]"
        >
          {notice}
        </p>
      )}

      {status === "loading" && (
        <p role="status" className="text-sm text-[#5B5A66]">
          Chargement de l&apos;équipe…
        </p>
      )}

      {status === "unavailable" && (
        <div role="status" className="text-sm">
          <p className="font-medium text-amber-800">{UNAVAILABLE_TITLE}</p>
          <p className="mt-1 text-xs text-[#5B5A66]">{UNAVAILABLE_DETAIL}</p>
          <button
            type="button"
            onClick={reload}
            className={`mt-2 min-h-11 rounded-xl border border-[#D4D4DE] px-4 py-2 text-sm font-bold hover:bg-zinc-100 ${FOCUS_RING}`}
          >
            Réessayer
          </button>
        </div>
      )}

      {status === "ready" && total > 0 && (
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="min-w-0 flex-1">
            <label htmlFor={`${uid}-query`} className="mb-1 block text-sm font-bold">
              Rechercher
            </label>
            <input
              id={`${uid}-query`}
              type="search"
              value={filter.query}
              placeholder="Prénom ou métier"
              autoComplete="off"
              onChange={(event) => onFilterChange({ ...filter, query: event.target.value })}
              onKeyDown={(event) => {
                // Échap vide la recherche ; le tiroir ne se ferme qu'à l'Échap suivant (champ vide).
                if (event.key !== "Escape" || searchEscape(filter.query) === "close") return;
                event.preventDefault();
                onFilterChange({ ...filter, query: "" });
              }}
              className={field}
            />
          </div>
          <div className="sm:w-44">
            <label htmlFor={`${uid}-office`} className="mb-1 block text-sm font-bold">
              Bureau
            </label>
            <select
              id={`${uid}-office`}
              value={filter.officeId ?? ""}
              onChange={(event) =>
                onFilterChange({
                  ...filter,
                  officeId: event.target.value === "" ? null : (event.target.value as Id),
                })
              }
              className={field}
            >
              {officeFilterChoices(offices).map((choice) => (
                <option key={choice.value} value={choice.value}>
                  {choice.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {status === "ready" && (
        <p role="status" className={empty ? "text-sm text-[#5B5A66]" : "sr-only"}>
          {empty}
        </p>
      )}

      {status === "ready" &&
        groups.map((group) => (
          <section key={group.officeId} aria-labelledby={`${uid}-${group.officeId}`}>
            <h3
              id={`${uid}-${group.officeId}`}
              className="mb-1 text-xs font-bold tracking-wide text-[#5B5A66] uppercase"
            >
              {group.countLabel}
            </h3>
            {group.rows.length === 0 ? (
              groupEmptyMessage(group, empty) && (
                <p className="px-1 py-2 text-sm text-[#5B5A66]">
                  {groupEmptyMessage(group, empty)}
                </p>
              )
            ) : (
              <ul className="flex flex-col">
                {group.rows.map((row) => (
                  <li key={row.id}>
                    <button
                      type="button"
                      ref={(element) => registry.row(row.id, element)}
                      onClick={() => onOpenAgent(row)}
                      className={`flex min-h-14 w-full items-center gap-3 rounded-2xl px-2 py-2 text-left hover:bg-zinc-50 ${FOCUS_RING}`}
                    >
                      <span
                        aria-hidden="true"
                        style={{
                          background: row.background,
                          boxShadow: `inset 0 0 0 2px ${row.color}`,
                        }}
                        className="flex size-10 shrink-0 items-center justify-center rounded-full text-base font-bold text-[#1C1B22]"
                      >
                        {row.initial}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-bold">{row.name}</span>
                        <span className="block truncate text-sm text-[#5B5A66]">{row.role}</span>
                      </span>
                      <span className="flex shrink-0 flex-col items-end gap-1">
                        <span className="rounded-full bg-zinc-100 px-2.5 py-1 text-xs font-bold text-[#3F3E4B]">
                          {row.badge}
                        </span>
                        {row.unrestricted && (
                          <span className="rounded-full bg-[#FEF3C7] px-2.5 py-1 text-xs font-bold text-[#78350F]">
                            <span className="sr-only">{PERMISSIONS_BADGE_PREFIX}</span>
                            {UNRESTRICTED_BADGE}
                          </span>
                        )}
                        <span className="rounded-full bg-[#EEF2FF] px-2.5 py-1 text-xs font-bold text-[#3730A3]">
                          <span className="sr-only">Modèle Claude : </span>
                          {row.modelBadge}
                        </span>
                      </span>
                      <ChevronRightIcon className="size-4 shrink-0 text-[#5B5A66]" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
    </section>
  );
}
