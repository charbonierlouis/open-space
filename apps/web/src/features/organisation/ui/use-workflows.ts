"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { CompanyApiFailure } from "../application/company-api";
import type { Agent } from "../domain/agent";
import type { AgentGroup } from "../domain/agent-group";
import type { Result } from "../domain/result";
import { workflowAgentChecker, type Workflow } from "../domain/workflow";
import { composeAgentsReader, composeWorkflows } from "./compose-workflows";
import { useOrganisation } from "./organisation-provider";
import { agentChoices, type EditorError, type EditorForm } from "./workflow-editor-view";
import { groupCheckOf } from "./workflow-agents";
import { workflowsChanged } from "./workflows-changed";
import { saveWorkflow } from "./workflow-save";
import { removeWorkflow, upsertWorkflow } from "./workflows-view";

export type WorkflowsState =
  | { readonly status: "loading" }
  | { readonly status: "error"; readonly failure: CompanyApiFailure }
  | { readonly status: "ready"; readonly workflows: readonly Workflow[] };

/**
 * Les workflows (par défaut et de l'entreprise), les agents de l'entreprise (qui tiennent les étapes) et
 * les actions : enregistrer, supprimer. `agentsReady` : tant que les agents n'ont pas été lus, on ne
 * valide ni n'ouvre l'éditeur (un agent encore inconnu passerait pour « renvoyé »).
 */
export function useWorkflows() {
  const [api] = useState(composeWorkflows);
  const [agentsReader] = useState(composeAgentsReader);
  const { offices } = useOrganisation();
  const [state, setState] = useState<WorkflowsState>({ status: "loading" });
  const [agents, setAgents] = useState<readonly Agent[] | null>(null);
  // `null` : pas lus ou illisibles ; une étape de groupe ne passe alors pas pour « à réparer ».
  const [groups, setGroups] = useState<readonly AgentGroup[] | null>(null);
  const [attempt, setAttempt] = useState(0);
  const isAgent = useMemo(() => workflowAgentChecker(agents ?? []), [agents]);
  const isGroup = useMemo(() => groupCheckOf(groups), [groups]);
  const withoutOffice = useMemo(
    () => (agents ?? []).filter((agent) => agent.officeId === null).map((agent) => agent.id),
    [agents],
  );
  const choices = useMemo(() => agentChoices(agents ?? [], offices), [agents, offices]);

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
    void agentsReader.listAgents().then((result) => {
      if (active && result.ok) setAgents(result.value);
    });
    void agentsReader.listGroups().then((result) => {
      if (active && result.ok) setGroups(result.value);
    });
    return () => {
      active = false;
    };
  }, [api, agentsReader, attempt]);

  // Un agent vient de créer un workflow : relecture silencieuse (la liste reste affichée).
  useEffect(
    () =>
      workflowsChanged.subscribe(() => {
        void api.list().then((result) => {
          if (result.ok) setState({ status: "ready", workflows: result.value });
        });
        void agentsReader.listAgents().then((result) => {
          if (result.ok) setAgents(result.value);
        });
        void agentsReader.listGroups().then((result) => {
          if (result.ok) setGroups(result.value);
        });
      }),
    [api, agentsReader],
  );

  const change = useCallback((update: (list: readonly Workflow[]) => Workflow[]) => {
    setState((current) =>
      current.status === "ready"
        ? { status: "ready", workflows: update(current.workflows) }
        : current,
    );
  }, []);

  const save = useCallback(
    async (form: EditorForm, editing: Workflow | null): Promise<Result<Workflow, EditorError>> => {
      const saved = await saveWorkflow({ api, form, editing, isAgent, isGroup });
      if (saved.ok) change((list) => upsertWorkflow(list, saved.value));
      return saved;
    },
    [api, isAgent, isGroup, change],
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
    setAgents(null);
    setAttempt((count) => count + 1);
  }, []);

  return {
    state,
    agents: agents ?? [],
    agentChoices: choices,
    isAgent,
    groups,
    offices,
    withoutOffice,
    agentsReady: agents !== null,
    save,
    remove,
    retry,
  };
}
