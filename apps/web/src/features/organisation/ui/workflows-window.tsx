"use client";

import { useId, useMemo, useRef, useState } from "react";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { PlusIcon } from "@/shared/ui/icons";
import type { Workflow } from "../domain/workflow";
import { TaskConfirmDialog } from "./task-confirm-dialog";
import { useOrganisation } from "./organisation-provider";
import { WorkflowOriginLine } from "./agent-origin";
import { WorkflowLaunchDialog } from "./workflow-launch-dialog";
import { launchableTasks, workflowFailureMessage } from "./workflow-launch-view";
import { useWorkflowRuns } from "./workflow-runs-provider";
import { WorkflowSchema } from "./workflow-schema";
import { useWorkflows } from "./use-workflows";
import { WorkflowEditorDialog } from "./workflow-editor-dialog";
import { duplicateEditor, type EditorForm } from "./workflow-editor-view";
import {
  deleteCopy,
  emptyMineMessage,
  failureMessage,
  workflowSections,
  type WorkflowCard,
} from "./workflows-view";

const EMPTY_SCHEMA = { name: "", steps: [], startStepId: "" } as const;

const outlined = `min-h-11 rounded-xl border border-[#D4D4DE] bg-white px-3 text-sm font-bold text-[#1C1B22] enabled:hover:bg-zinc-100 disabled:opacity-50 ${FOCUS_RING}`;

type Dialog =
  | { kind: "editor"; editing: Workflow | null; initial: EditorForm | null }
  | { kind: "delete"; card: WorkflowCard }
  | { kind: "launch"; workflowId: string }
  | null;

/**
 * Contenu de la fenêtre « Workflows » (aussi l'onglet « Workflows » de la boutique, #75) : « Mes workflows »
 * (utiliser, modifier, dupliquer, supprimer avec confirmation) et « Par défaut » (utiliser = ouvrir sa copie
 * dans l'éditeur, dupliquer), chacun avec son mini-schéma, et le bouton « Créer un workflow ». L'éditeur et
 * le choix d'une tâche à confier s'ouvrent par-dessus.
 */
export function WorkflowsWindow() {
  const { state, agents, agentChoices, isAgent, withoutOffice, agentsReady, save, remove, retry } =
    useWorkflows();
  const uid = useId();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [launchError, setLaunchError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const runs = useWorkflowRuns();
  const { tasks } = useOrganisation();
  const taskChoices = useMemo(() => launchableTasks(tasks), [tasks]);
  const createButton = useRef<HTMLButtonElement>(null);
  // Le bouton qui a ouvert la fenêtre secondaire reçoit le focus à sa fermeture.
  const opener = useRef<HTMLElement | null>(null);

  const open = (next: Dialog, trigger: HTMLElement | null) => {
    opener.current = trigger;
    setFailure(null);
    setDeleteError(null);
    setLaunchError(null);
    setDialog(next);
  };
  const close = () => {
    setDialog(null);
    // La fenêtre secondaire est démontée : le focus revient au bouton, ou à « Créer » s'il a disparu.
    queueMicrotask(() => {
      const target = opener.current?.isConnected ? opener.current : createButton.current;
      target?.focus();
    });
  };

  const workflows = state.status === "ready" ? state.workflows : [];
  const sections = workflowSections(workflows, isAgent, withoutOffice, { tasks, agents });
  const find = (id: string) => workflows.find((workflow) => workflow.id === id) ?? null;

  // « Dupliquer » ne crée rien : la copie s'ouvre dans l'éditeur, à compléter (un agent par étape pour
  // un workflow par défaut), et n'existe qu'une fois enregistrée.
  const duplicateAndEdit = (card: WorkflowCard, trigger: HTMLElement) => {
    const source = find(card.id);
    if (source) open({ kind: "editor", editing: null, initial: duplicateEditor(source) }, trigger);
  };

  // « Utiliser » : un workflow par défaut s'ouvre en copie à compléter ; un des miens se confie à une tâche.
  const chooseWorkflow = (card: WorkflowCard, trigger: HTMLElement) => {
    setInfo(null);
    if (card.use.mode === "duplicate") duplicateAndEdit(card, trigger);
    else open({ kind: "launch", workflowId: card.id }, trigger);
  };

  const launch = async (taskId: string, workflow: Workflow) => {
    setBusy(true);
    setLaunchError(null);
    const result = await runs.launch(taskId, workflow.id);
    setBusy(false);
    if (!result.ok) return setLaunchError(workflowFailureMessage(result.error, workflow.steps));
    const title = tasks.find((task) => task.id === taskId)?.title ?? "La tâche";
    close();
    setInfo(
      `« ${title} » est confiée au workflow « ${workflow.name} ». Suivez-la dans le tableau des tâches.`,
    );
  };

  const confirmDelete = async (card: WorkflowCard) => {
    setBusy(true);
    const removed = await remove(card.id);
    setBusy(false);
    if (!removed.ok) setDeleteError(failureMessage(removed.error));
    else close();
  };

  const renderCard = (card: WorkflowCard) => (
    <li
      key={card.id}
      className="flex flex-col gap-3 rounded-2xl border border-[#D4D4DE] bg-white p-4 max-sm:p-3"
    >
      <div className="flex min-w-0 flex-col gap-2">
        <h4 className="text-base font-extrabold break-words">
          {card.name}
          {card.needsRepair && (
            <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 align-middle text-xs font-bold text-amber-900">
              À réparer
            </span>
          )}
        </h4>
        <p className="text-sm text-[#5B5A66]">{card.summary}</p>
        {card.origin && <WorkflowOriginLine origin={card.origin} />}
        {card.needsRepair && (
          <p className="mt-1 text-sm font-medium text-amber-900">
            Un agent a été renvoyé ou n&apos;est pas choisi : modifiez le workflow pour en choisir
            un autre. Il ne se lance pas tant que ce n&apos;est pas fait.
          </p>
        )}
        {card.description && (
          <p className="mt-1 text-sm break-words text-[#34333D]">{card.description}</p>
        )}
      </div>
      <WorkflowSchema workflow={find(card.id) ?? EMPTY_SCHEMA} />
      {card.use.hint && (
        <p id={`${uid}-use-hint-${card.id}`} className="text-sm text-amber-900">
          {card.use.hint}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy || !agentsReady || card.use.disabled}
          aria-label={`Utiliser « ${card.name} »`}
          aria-describedby={card.use.hint ? `${uid}-use-hint-${card.id}` : undefined}
          onClick={(event) => chooseWorkflow(card, event.currentTarget)}
          className={`min-h-11 rounded-xl bg-[#4F46E5] px-3 text-sm font-bold text-white enabled:hover:bg-[#4338CA] disabled:opacity-50 ${FOCUS_RING}`}
        >
          Utiliser
        </button>
        {card.editable && (
          <button
            type="button"
            disabled={busy || !agentsReady}
            aria-label={`Modifier « ${card.name} »`}
            onClick={(event) =>
              open({ kind: "editor", editing: find(card.id), initial: null }, event.currentTarget)
            }
            className={outlined}
          >
            Modifier
          </button>
        )}
        <button
          type="button"
          disabled={busy || !agentsReady}
          aria-label={`Dupliquer « ${card.name} »`}
          onClick={(event) => duplicateAndEdit(card, event.currentTarget)}
          className={outlined}
        >
          Dupliquer
        </button>
        {card.deletable && (
          <button
            type="button"
            disabled={busy}
            aria-label={`Supprimer « ${card.name} »`}
            onClick={(event) => open({ kind: "delete", card }, event.currentTarget)}
            className={`${outlined} text-[#991B1B]`}
          >
            Supprimer
          </button>
        )}
      </div>
    </li>
  );

  return (
    <section aria-label="Workflows" className="flex flex-col gap-5 text-left">
      <div className="flex justify-end">
        <button
          ref={createButton}
          type="button"
          disabled={state.status !== "ready" || !agentsReady}
          onClick={(event) =>
            open({ kind: "editor", editing: null, initial: null }, event.currentTarget)
          }
          className={`flex min-h-11 items-center gap-2 rounded-2xl bg-[#4F46E5] px-4 py-2 text-sm font-bold text-white hover:bg-[#4338CA] disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`}
        >
          <PlusIcon className="size-4" />
          Créer un workflow
        </button>
      </div>

      <p role="status" className={info ? "text-sm font-medium text-[#065F46]" : "sr-only"}>
        {info}
      </p>

      {failure && (
        <p role="alert" className="text-sm font-medium text-red-800">
          {failure}
        </p>
      )}

      {state.status === "loading" && (
        <p role="status" className="text-sm text-[#5B5A66]">
          Chargement des workflows…
        </p>
      )}

      {state.status === "error" && (
        <div role="alert" className="text-sm">
          <p className="font-medium text-amber-800">
            Les workflows n&apos;ont pas pu être chargés. {failureMessage(state.failure)}
          </p>
          <button type="button" onClick={retry} className={`mt-2 ${outlined}`}>
            Réessayer
          </button>
        </div>
      )}

      {state.status === "ready" && (
        <>
          <section aria-labelledby={`${uid}-mine`} className="flex flex-col gap-3">
            <h3 id={`${uid}-mine`} className="text-lg font-bold">
              Mes workflows
            </h3>
            {sections.mine.length === 0 ? (
              <p className="text-sm text-[#5B5A66]">{emptyMineMessage}</p>
            ) : (
              <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {sections.mine.map(renderCard)}
              </ul>
            )}
          </section>
          <section aria-labelledby={`${uid}-default`} className="flex flex-col gap-3">
            <h3 id={`${uid}-default`} className="text-lg font-bold">
              Par défaut
            </h3>
            <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {sections.defaults.map(renderCard)}
            </ul>
          </section>
        </>
      )}

      {dialog?.kind === "editor" && (
        <WorkflowEditorDialog
          editing={dialog.editing}
          agents={agentChoices}
          isAgent={isAgent}
          initial={dialog.initial}
          onSave={async (form) => {
            const saved = await save(form, dialog.editing);
            if (saved.ok) close();
            return saved;
          }}
          onClose={close}
        />
      )}
      {dialog?.kind === "launch" && (
        <WorkflowLaunchDialog
          task={null}
          tasks={taskChoices}
          workflowId={dialog.workflowId}
          loadCatalogue={runs.loadCatalogue}
          pending={busy}
          error={launchError}
          onLaunch={(taskId, workflow) => void launch(taskId, workflow)}
          onClose={close}
        />
      )}
      {dialog?.kind === "delete" && (
        <TaskConfirmDialog
          {...deleteCopy(dialog.card)}
          pending={busy}
          error={deleteError}
          onConfirm={() => void confirmDelete(dialog.card)}
          onClose={close}
        />
      )}
    </section>
  );
}
