"use client";

import type { ReactNode } from "react";
import { useOrganisationSession } from "@/features/organisation/ui/organisation-provider";
import { WorkflowRunsProvider } from "@/features/organisation/ui/workflow-runs-provider";
import { useLiveWork } from "./live-work-provider";

/**
 * Composition : après un lancement, une relance ou un arrêt de workflow, relit les tâches et demande
 * une répartition sans attendre le passage périodique de 30 s (comme `requestingDispatch`).
 */
export function WorkflowRunsHost({ children }: { children: ReactNode }) {
  const session = useOrganisationSession();
  const { requestDispatch } = useLiveWork();
  return (
    <WorkflowRunsProvider
      onChanged={() => {
        void session.refresh();
        requestDispatch();
      }}
    >
      {children}
    </WorkflowRunsProvider>
  );
}
