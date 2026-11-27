"use client";

import { useEffect, useState } from "react";
import type { ProjectCatalogue } from "../application/project-catalogue";
import {
  projectListState,
  shouldMarkUnavailableOnUnlink,
  shouldRefreshOnLink,
  type ProjectListState,
} from "./project-choice-view";

/**
 * Liste des projets de l'ordinateur : demandée au montage, puis à chaque `refresh()`. Sans
 * catalogue, elle est indisponible. Une réponse périmée (nouvelle demande, démontage) est ignorée.
 */
export function useProjectList(
  catalogue: ProjectCatalogue | null,
  linked = false,
): {
  list: ProjectListState;
  refresh: () => void;
} {
  const [list, setList] = useState<ProjectListState>(
    catalogue ? { status: "loading" } : { status: "unavailable" },
  );
  const [round, setRound] = useState(0);

  useEffect(() => {
    if (!catalogue) return;
    let current = true;
    void catalogue.list().then((listing) => {
      if (current) setList(projectListState(listing));
    });
    return () => {
      current = false;
    };
  }, [catalogue, round]);

  const refresh = () => {
    if (!catalogue) return;
    setList({ status: "loading" });
    setRound((n) => n + 1);
  };

  // Retour de la liaison avec l'ordinateur : la liste est toujours redemandée, et marquée « indisponible » à la perte de la liaison (ajustement
  // d'état pendant le rendu, sur le changement de `linked`).
  const [wasLinked, setWasLinked] = useState(linked);
  if (wasLinked !== linked) {
    setWasLinked(linked);
    if (catalogue && shouldMarkUnavailableOnUnlink(wasLinked, linked, list)) {
      setList({ status: "unavailable" });
    }
    if (catalogue && shouldRefreshOnLink(wasLinked, linked, list)) refresh();
  }

  return { list, refresh };
}
