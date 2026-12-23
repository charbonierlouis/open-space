"use client";

import { useId, type ReactNode } from "react";
import type { Id } from "@open-space/shared/domain";
import { BUTTON, chipClass } from "@/shared/ui/button";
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
  "min-h-11 w-full rounded-xl border border-line-strong bg-night px-3 py-2 text-sm text-ink " +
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
  questions,
}: {
  filter: TeamFilter;
  onFilterChange: (filter: TeamFilter) => void;
  notice: string | null;
  onOpenAgent: (agent: TeamRowView) => void;
  onHire: () => void;
  registry: TeamFocusRegistry;
  questions?: ReactNode;
}) {
  const { status, offices, agentsByOffice, reload } = useOrganisation();
  const uid = useId();
  const total = offices.reduce((sum, office) => sum + (agentsByOffice[office.id]?.length ?? 0), 0);
  const groups = teamGroups(offices, agentsByOffice, filter);
  const shown = groups.reduce((sum, group) => sum + group.rows.length, 0);
  const empty = teamEmptyMessage(filter, total, shown);

  return (
    <section aria-label="Liste de l'équipe" className="flex flex-col gap-4 px-6 pb-6 max-sm:px-5">
      {/* Le titre est celui de la fenêtre ; ce résumé reçoit le focus à l'ouverture et au retour. */}
      <p
        ref={(element) => registry.listHeading(element)}
        tabIndex={-1}
        className={status === "ready" ? "text-sm font-medium text-muted outline-none" : "sr-only"}
      >
        {status === "ready"
          ? `${total} agent${total > 1 ? "s" : ""} dans ${offices.length} bureau${offices.length > 1 ? "x" : ""}`
          : "Mon équipe"}
      </p>

      {questions}

      {/* Le texte est annoncé par la région vocale de `TeamPanel` (toujours montée) : pas de doublon. */}
      {notice && (
        <p
          aria-hidden="true"
          className="rounded-xl bg-success/10 px-3 py-2 text-sm font-medium text-success"
        >
          {notice}
        </p>
      )}

      {status === "loading" && (
        <p role="status" className="text-sm text-muted">
          Chargement de l&apos;équipe…
        </p>
      )}

      {status === "unavailable" && (
        <div role="status" className="text-sm">
          <p className="font-medium text-warning">{UNAVAILABLE_TITLE}</p>
          <p className="mt-1 text-xs text-muted">{UNAVAILABLE_DETAIL}</p>
          <button type="button" onClick={reload} className={`${BUTTON.secondary} mt-2`}>
            Réessayer
          </button>
        </div>
      )}

      {status === "ready" && total > 0 && (
        <div className="flex flex-col gap-3">
          <div className="relative">
            <label htmlFor={`${uid}-query`} className="sr-only">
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
                // Échap vide la recherche ; la fenêtre ne se ferme qu'à l'Échap suivant (champ vide).
                if (event.key !== "Escape" || searchEscape(filter.query) === "close") return;
                event.preventDefault();
                onFilterChange({ ...filter, query: "" });
              }}
              className={field}
            />
          </div>
          <div role="group" aria-label="Filtrer par bureau" className="flex flex-wrap gap-2">
            {officeFilterChoices(offices).map((choice) => (
              <button
                key={choice.value}
                type="button"
                aria-pressed={(filter.officeId ?? "") === choice.value}
                onClick={() =>
                  onFilterChange({
                    ...filter,
                    officeId: choice.value === "" ? null : (choice.value as Id),
                  })
                }
                className={chipClass((filter.officeId ?? "") === choice.value)}
              >
                {choice.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {status === "ready" && (
        <p role="status" className={empty ? "text-sm text-muted" : "sr-only"}>
          {empty}
        </p>
      )}

      {status === "ready" &&
        groups.map((group) => (
          <section key={group.officeId} aria-labelledby={`${uid}-${group.officeId}`}>
            <h3 id={`${uid}-${group.officeId}`} className="mb-2 text-[13px] font-medium text-muted">
              {group.countLabel}
            </h3>
            {group.rows.length === 0 ? (
              groupEmptyMessage(group, empty) && (
                <p className="px-1 py-2 text-sm text-muted">{groupEmptyMessage(group, empty)}</p>
              )
            ) : (
              <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {group.rows.map((row) => (
                  <li key={row.id}>
                    <button
                      type="button"
                      ref={(element) => registry.row(row.id, element)}
                      onClick={() => onOpenAgent(row)}
                      className={`flex h-full min-h-14 w-full flex-wrap content-start items-center gap-x-3 gap-y-2 rounded-xl border border-line bg-surface2 p-3.5 text-left hover:border-line-strong ${FOCUS_RING}`}
                    >
                      <span
                        aria-hidden="true"
                        style={{
                          background: row.background,
                          boxShadow: `inset 0 0 0 2px ${row.color}`,
                        }}
                        className="flex size-10 shrink-0 items-center justify-center rounded-full text-base font-bold text-night"
                      >
                        {row.initial}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-bold">{row.name}</span>
                        <span className="block truncate text-sm text-muted">{row.role}</span>
                      </span>
                      <span className="order-last flex basis-full flex-wrap gap-1.5">
                        <span className="rounded-full border border-line bg-surface px-2.5 py-1 text-xs font-bold text-ink">
                          {row.badge}
                        </span>
                        {row.unrestricted && (
                          <span className="rounded-full bg-warning/10 px-2.5 py-1 text-xs font-bold text-warning">
                            <span className="sr-only">{PERMISSIONS_BADGE_PREFIX}</span>
                            {UNRESTRICTED_BADGE}
                          </span>
                        )}
                        <span className="rounded-full bg-accent/10 px-2.5 py-1 text-xs font-bold text-accent">
                          <span className="sr-only">Modèle Claude : </span>
                          {row.modelBadge}
                        </span>
                      </span>
                      <ChevronRightIcon className="size-4 shrink-0 text-muted" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}

      <button
        type="button"
        disabled={status !== "ready"}
        onClick={onHire}
        className={`${BUTTON.primary} self-end max-sm:w-full`}
      >
        <PlusIcon className="size-4" />
        Embaucher un agent
      </button>
    </section>
  );
}
