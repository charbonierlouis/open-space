"use client";

import { useId } from "react";
import type { Id } from "@open-space/shared/domain";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { DeliverableCards } from "./deliverable-cards";
import { useDeliverableList } from "./use-deliverable-list";

/** Livrables d'un agent (fiche de l'agent) : les fiches, et l'aperçu d'un clic. */
export function AgentDeliverables({
  agentId,
  name,
  onOpenTask,
}: {
  agentId: Id;
  name: string;
  onOpenTask?: (taskId: string) => void;
}) {
  const uid = useId();
  const { state, loadMore, retry } = useDeliverableList({ agentId });
  return (
    <section aria-labelledby={`${uid}-title`} className="mx-4 flex flex-col gap-3 pb-6">
      <h3 id={`${uid}-title`} className="text-base font-bold">
        Livrables de {name}
      </h3>
      {state.status === "loading" && (
        <p role="status" className="text-sm text-muted">
          Chargement des livrables…
        </p>
      )}
      {state.status === "error" && (
        <p role="alert" className="flex flex-wrap items-center gap-3 text-sm text-danger">
          Les livrables n&apos;ont pas pu être chargés.
          <button
            type="button"
            onClick={retry}
            className={`min-h-11 rounded-xl border border-danger/40 bg-surface px-4 font-extrabold ${FOCUS_RING}`}
          >
            Réessayer
          </button>
        </p>
      )}
      {state.status === "ready" &&
        (state.deliverables.length === 0 ? (
          <p className="text-sm text-muted">{name} n&apos;a pas encore produit de livrable.</p>
        ) : (
          <>
            <DeliverableCards
              deliverables={state.deliverables}
              label={`Livrables de ${name}`}
              {...(onOpenTask && { onOpenTask })}
            />
            {state.nextOffset !== null && (
              <button
                type="button"
                disabled={state.loadingMore}
                onClick={loadMore}
                className={`min-h-11 self-center rounded-xl border border-line-strong bg-surface px-5 text-sm font-extrabold enabled:hover:bg-surface2 disabled:opacity-50 ${FOCUS_RING}`}
              >
                Voir plus
              </button>
            )}
          </>
        ))}
    </section>
  );
}
