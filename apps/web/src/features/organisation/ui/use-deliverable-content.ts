"use client";

import { useCallback, useEffect, useState } from "react";
import type { TaskDeliverable } from "../domain/deliverable";
import { useDeliverableAccess } from "./deliverable-access-context";
import { EMPTY_LOAD, rendererFor, type DeliverableLoad } from "./deliverable-preview-view";

type Stored = { readonly key: string; readonly load: DeliverableLoad };

/**
 * Contenu d'un livrable, lu sur l'ordinateur à l'ouverture (jamais par le serveur). Pas de lecture
 * sans ordinateur relié, pour un type « autre » (téléchargement à la demande) ni pour un refus connu
 * d'avance (`previewView` l'affiche). `retry` relance après un échec passager.
 */
export function useDeliverableContent(deliverable: TaskDeliverable): {
  load: DeliverableLoad;
  retry: () => void;
} {
  const { linked, read } = useDeliverableAccess();
  const [attempt, setAttempt] = useState(0);
  const [stored, setStored] = useState<Stored | null>(null);
  const [progress, setProgress] = useState<{
    key: string;
    value?: number;
    compiling: boolean;
  } | null>(null);
  const key = `${deliverable.id}#${attempt}#${linked}`;
  const wanted = linked && rendererFor(deliverable.kind) !== "download";

  useEffect(() => {
    if (!wanted) return;
    let active = true;
    void read(deliverable, {
      onProgress: (value) =>
        active &&
        setProgress((current) => ({
          key,
          value,
          compiling: current?.key === key && current.compiling,
        })),
      onCompiling: () => active && setProgress({ key, compiling: true }),
    }).then((result) => {
      if (!active) return;
      setStored({
        key,
        load: result.ok
          ? { status: "ready", file: result.value }
          : {
              status: "failed",
              reason: result.error.reason,
              ...(result.error.bytes !== undefined && { bytes: result.error.bytes }),
            },
      });
    });
    return () => {
      active = false;
    };
  }, [wanted, read, deliverable, key]);

  const load: DeliverableLoad = !wanted
    ? EMPTY_LOAD
    : stored?.key === key
      ? stored.load
      : progress?.key === key
        ? {
            status: "loading",
            ...(progress.value !== undefined && { progress: progress.value }),
            ...(progress.compiling && { compiling: true }),
          }
        : { status: "loading" };
  const retry = useCallback(() => setAttempt((count) => count + 1), []);
  return { load, retry };
}
