"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { CompanyApiFailure } from "../application/company-api";
import { err, ok, type Result } from "../domain/result";
import type { Workflow } from "../domain/workflow";
import { workflowRoleChecker } from "../domain/workflow-role";
import { composeWorkflows } from "./compose-workflows";
import type { EditorError, EditorForm } from "./workflow-editor-view";
import { saveWorkflow } from "./workflow-save";
import { removeWorkflow, upsertWorkflow } from "./workflows-view";
import { useCustomProfiles } from "./use-custom-profiles";

export type WorkflowsState =
  | { readonly status: "loading" }
  | { readonly status: "error"; readonly failure: CompanyApiFailure }
  | { readonly status: "ready"; readonly workflows: readonly Workflow[] };

/** Les workflows (par défaut et de l'entreprise) et leurs actions : enregistrer, dupliquer, supprimer. */
export function useWorkflows() {
  const [api] = useState(composeWorkflows);
  const { profiles, loaded: rolesReady } = useCustomProfiles();
  const [state, setState] = useState<WorkflowsState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const isRole = useMemo(() => workflowRoleChecker(profiles), [profiles]);
  const agents = useMemo(
    () => profiles.map((profile) => ({ id: profile.id, label: profile.jobTitle })),
    [profiles],
  );

  useEffect(() => {
    let active = true;
    void api.list().then((result) => {
      if (!active) return;
      setState(
        result.ok
          ? { status: "ready", workflows: result.value }
          : { status: "error", failure: result.error },
      );
    });
    return () => {
      active = false;
    };
  }, [api, attempt]);

  const change = useCallback((update: (list: readonly Workflow[]) => Workflow[]) => {
    setState((current) =>
      current.status === "ready"
        ? { status: "ready", workflows: update(current.workflows) }
        : current,
    );
  }, []);

  const save = useCallback(
    async (form: EditorForm, editing: Workflow | null): Promise<Result<Workflow, EditorError>> => {
      const saved = await saveWorkflow({ api, form, editing, isRole });
      if (saved.ok) change((list) => upsertWorkflow(list, saved.value));
      return saved;
    },
    [api, isRole, change],
  );

  const duplicate = useCallback(
    async (id: string): Promise<Result<Workflow, CompanyApiFailure>> => {
      const copy = await api.duplicate(id);
      if (copy.ok) change((list) => upsertWorkflow(list, copy.value));
      return copy.ok ? ok(copy.value) : err(copy.error);
    },
    [api, change],
  );

  const remove = useCallback(
    async (id: string): Promise<Result<void, CompanyApiFailure>> => {
      const removed = await api.remove(id);
      if (removed.ok) change((list) => removeWorkflow(list, id));
      return removed;
    },
    [api, change],
  );

  const retry = useCallback(() => {
    setState({ status: "loading" });
    setAttempt((count) => count + 1);
  }, []);

  return { state, agents, isRole, rolesReady, save, duplicate, remove, retry };
}
