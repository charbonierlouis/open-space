"use client";

import { BUTTON, chipClass } from "@/shared/ui/button";
import { FIELD } from "@/shared/ui/surface";
import { useEffect, useId, useState } from "react";
import type { DeliverableKind } from "@open-space/shared/domain";
import { DeliverableCards } from "./deliverable-cards";
import { useDeliverableAccess } from "./deliverable-access-context";
import { filtersOf, galleryEmptyText, KIND_FILTERS } from "./deliverable-gallery-view";
import { useOrganisation } from "./organisation-provider";
import { useDeliverableList } from "./use-deliverable-list";

/**
 * Galerie des livrables de l'entreprise : filtres par bureau et par type, recherche, pagination. Les
 * fiches (métadonnées) s'affichent même sans ordinateur relié ; leur contenu, lui, n'est lu que
 * dans l'aperçu, sur l'ordinateur. `onOpenTask` : « Ouvrir la tâche » dans l'aperçu.
 */
export function DeliverableGallery({ onOpenTask }: { onOpenTask: (taskId: string) => void }) {
  const uid = useId();
  const { offices } = useOrganisation();
  const { linked } = useDeliverableAccess();
  const [officeId, setOfficeId] = useState("");
  const [kind, setKind] = useState<DeliverableKind | "">("");
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");

  // La recherche part 300 ms après la dernière frappe.
  useEffect(() => {
    const timer = setTimeout(() => setQ(typed), 300);
    return () => clearTimeout(timer);
  }, [typed]);

  const filters = filtersOf({ officeId, kind, q });
  const { state, loadMore, retry } = useDeliverableList(filters);

  const officeChoices = [
    { value: "", label: "Tous les bureaux" },
    ...offices.map((office) => ({ value: office.id, label: office.name })),
  ];

  return (
    <div className="flex flex-col gap-4">
      {!linked && (
        <p
          role="note"
          className="rounded-xl bg-warning/10 px-3 py-2 text-sm font-bold text-warning"
        >
          Ordinateur non relié : les fiches restent visibles, mais pas le contenu. Reliez votre
          ordinateur pour afficher un livrable.
        </p>
      )}
      <form
        role="search"
        aria-label="Filtrer les livrables"
        onSubmit={(event) => {
          event.preventDefault();
          setQ(typed);
        }}
        className="flex flex-col gap-3"
      >
        <div>
          <label htmlFor={`${uid}-q`} className="sr-only">
            Rechercher
          </label>
          <input
            id={`${uid}-q`}
            type="search"
            value={typed}
            maxLength={200}
            placeholder="Titre ou chemin"
            onChange={(event) => setTyped(event.target.value)}
            className={FIELD}
          />
        </div>
        <div role="group" aria-label="Bureau" className="flex flex-wrap gap-2">
          {officeChoices.map((choice) => (
            <button
              key={choice.value}
              type="button"
              aria-pressed={officeId === choice.value}
              onClick={() => setOfficeId(choice.value)}
              className={chipClass(officeId === choice.value)}
            >
              {choice.label}
            </button>
          ))}
        </div>
        <div role="group" aria-label="Type" className="flex flex-wrap gap-2">
          {KIND_FILTERS.map((choice) => (
            <button
              key={choice.value}
              type="button"
              aria-pressed={kind === choice.value}
              onClick={() => setKind(choice.value)}
              className={chipClass(kind === choice.value)}
            >
              {choice.label}
            </button>
          ))}
        </div>
      </form>

      {state.status === "loading" && (
        <p role="status" className="text-sm text-muted">
          Chargement des livrables…
        </p>
      )}
      {state.status === "error" && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger"
        >
          <span className="font-medium">Les livrables n&apos;ont pas pu être chargés.</span>
          <button type="button" onClick={retry} className={BUTTON.secondary}>
            Réessayer
          </button>
        </div>
      )}
      {state.status === "ready" &&
        (state.deliverables.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-line-strong bg-surface2 p-6 text-center text-sm">
            {galleryEmptyText(filters)}
          </p>
        ) : (
          <>
            <p role="status" className="text-sm text-muted">
              {state.deliverables.length} livrable{state.deliverables.length > 1 ? "s" : ""}
              {state.nextOffset !== null ? " affichés, d'autres suivent" : ""}
            </p>
            <DeliverableCards
              deliverables={state.deliverables}
              label="Livrables de l'entreprise"
              onOpenTask={onOpenTask}
            />
            {state.moreFailed && (
              <p role="alert" className="text-sm font-medium text-danger">
                La page suivante n&apos;a pas pu être chargée.
              </p>
            )}
            {state.nextOffset !== null && (
              <button
                type="button"
                disabled={state.loadingMore}
                onClick={loadMore}
                className={`${BUTTON.secondary} self-center`}
              >
                {state.loadingMore ? "Chargement…" : "Voir plus"}
              </button>
            )}
          </>
        ))}
    </div>
  );
}
