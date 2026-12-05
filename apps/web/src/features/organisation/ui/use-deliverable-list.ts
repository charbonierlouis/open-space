"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { DeliverableFilters } from "../application/organisation-api";
import type { TaskDeliverable } from "../domain/deliverable";
import { composeDeliverableList } from "./compose-deliverables";
import { mergePage } from "./deliverable-gallery-view";

export type DeliverableListState =
  | { readonly status: "loading" }
  | { readonly status: "error" }
  | {
      readonly status: "ready";
      readonly deliverables: readonly TaskDeliverable[];
      /** `offset` de la page suivante, `null` à la dernière. */
      readonly nextOffset: number | null;
      readonly loadingMore: boolean;
      readonly moreFailed: boolean;
    };

type Stored = { readonly key: string; readonly state: DeliverableListState };

const LOADING: DeliverableListState = { status: "loading" };

/**
 * Les livrables de l'entreprise (métadonnées) pour ces filtres, page après page. Un changement de
 * filtres repart d'un état « chargement » sans l'écrire dans un effet : l'état est rangé avec la clé
 * des filtres, un état d'une autre clé compte pour « chargement ».
 */
export function useDeliverableList(filters: DeliverableFilters, enabled = true) {
  const [api] = useState(composeDeliverableList);
  const [attempt, setAttempt] = useState(0);
  const [stored, setStored] = useState<Stored | null>(null);
  const filtersKey = JSON.stringify(filters);
  const key = `${filtersKey}#${attempt}`;
  const stable = useMemo<DeliverableFilters>(() => JSON.parse(filtersKey), [filtersKey]);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void api.listDeliverables(stable).then((result) => {
      if (!active) return;
      setStored({
        key,
        state: result.ok
          ? {
              status: "ready",
              deliverables: result.value.deliverables,
              nextOffset: result.value.nextOffset,
              loadingMore: false,
              moreFailed: false,
            }
          : { status: "error" },
      });
    });
    return () => {
      active = false;
    };
  }, [api, stable, key, enabled]);

  const state = stored?.key === key ? stored.state : LOADING;

  const loadMore = useCallback(() => {
    if (state.status !== "ready" || state.nextOffset === null || state.loadingMore) return;
    const { nextOffset, deliverables } = state;
    setStored({ key, state: { ...state, loadingMore: true, moreFailed: false } });
    void api.listDeliverables({ ...stable, offset: nextOffset }).then((result) => {
      setStored((current) => {
        if (current?.key !== key || current.state.status !== "ready") return current;
        return {
          key,
          state: result.ok
            ? {
                status: "ready",
                deliverables: mergePage(deliverables, result.value.deliverables, nextOffset),
                nextOffset: result.value.nextOffset,
                loadingMore: false,
                moreFailed: false,
              }
            : { ...current.state, loadingMore: false, moreFailed: true },
        };
      });
    });
  }, [api, stable, key, state]);

  const retry = useCallback(() => setAttempt((count) => count + 1), []);

  return { state, loadMore, retry };
}
