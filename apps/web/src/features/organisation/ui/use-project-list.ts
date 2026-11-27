"use client";

import { useEffect, useState } from "react";
import type { ProjectCatalogue } from "../application/project-catalogue";
import { projectListState, type ProjectListState } from "./project-choice-view";

/**
 * Liste des projets de l'ordinateur : demandée au montage, puis à chaque `refresh()`. Sans
 * catalogue, elle est indisponible. Une réponse périmée (nouvelle demande, démontage) est ignorée.
 */
export function useProjectList(catalogue: ProjectCatalogue | null): {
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

  return { list, refresh };
}
