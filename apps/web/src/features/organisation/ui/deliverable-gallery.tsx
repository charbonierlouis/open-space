"use client";

import { useEffect, useId, useState } from "react";
import type { DeliverableKind } from "@open-space/shared/domain";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { DeliverableCards } from "./deliverable-cards";
import { useDeliverableAccess } from "./deliverable-access-context";
import { filtersOf, galleryEmptyText, KIND_FILTERS } from "./deliverable-gallery-view";
import { useOrganisation } from "./organisation-provider";
import { useDeliverableList } from "./use-deliverable-list";

const FIELD = `min-h-11 w-full rounded-xl border border-[#8E8EA0] bg-white px-3 py-2 text-sm text-[#1C1B22] ${FOCUS_RING}`;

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

  return (
    <div className="flex flex-col gap-4">
      {!linked && (
        <p
          role="note"
          className="rounded-xl bg-[#FEF3C7] px-3 py-2 text-sm font-bold text-[#78350F]"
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
        className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_12rem_12rem]"
      >
        <div>
          <label htmlFor={`${uid}-q`} className="mb-1 block text-sm font-bold">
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
        <div>
          <label htmlFor={`${uid}-office`} className="mb-1 block text-sm font-bold">
            Bureau
          </label>
          <select
            id={`${uid}-office`}
            value={officeId}
            onChange={(event) => setOfficeId(event.target.value)}
            className={FIELD}
          >
            <option value="">Tous les bureaux</option>
            {offices.map((office) => (
              <option key={office.id} value={office.id}>
                {office.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={`${uid}-kind`} className="mb-1 block text-sm font-bold">
            Type
          </label>
          <select
            id={`${uid}-kind`}
            value={kind}
            onChange={(event) => setKind(event.target.value as DeliverableKind | "")}
            className={FIELD}
          >
            {KIND_FILTERS.map((choice) => (
              <option key={choice.value} value={choice.value}>
                {choice.label}
              </option>
            ))}
          </select>
        </div>
      </form>

      {state.status === "loading" && (
        <p role="status" className="text-sm text-[#4B4A55]">
          Chargement des livrables…
        </p>
      )}
      {state.status === "error" && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800"
        >
          <span className="font-medium">Les livrables n&apos;ont pas pu être chargés.</span>
          <button
            type="button"
            onClick={retry}
            className={`min-h-11 rounded-xl border border-red-300 bg-white px-4 font-extrabold ${FOCUS_RING}`}
          >
            Réessayer
          </button>
        </div>
      )}
      {state.status === "ready" &&
        (state.deliverables.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-[#D4D4DE] bg-[#FAF9F6] p-6 text-center text-sm">
            {galleryEmptyText(filters)}
          </p>
        ) : (
          <>
            <p role="status" className="text-sm text-[#4B4A55]">
              {state.deliverables.length} livrable{state.deliverables.length > 1 ? "s" : ""}
              {state.nextOffset !== null ? " affichés, d'autres suivent" : ""}
            </p>
            <DeliverableCards
              deliverables={state.deliverables}
              label="Livrables de l'entreprise"
              onOpenTask={onOpenTask}
            />
            {state.moreFailed && (
              <p role="alert" className="text-sm font-medium text-red-800">
                La page suivante n&apos;a pas pu être chargée.
              </p>
            )}
            {state.nextOffset !== null && (
              <button
                type="button"
                disabled={state.loadingMore}
                onClick={loadMore}
                className={`min-h-11 self-center rounded-xl border border-[#D4D4DE] bg-white px-5 text-sm font-extrabold enabled:hover:bg-zinc-100 disabled:opacity-50 ${FOCUS_RING}`}
              >
                {state.loadingMore ? "Chargement…" : "Voir plus"}
              </button>
            )}
          </>
        ))}
    </div>
  );
}
