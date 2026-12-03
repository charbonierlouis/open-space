"use client";

import { useEffect, useId, useMemo, useState } from "react";
import type { Id } from "@open-space/shared/domain";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { SubDialog } from "@/shared/ui/sub-dialog";
import type { CompanyApiFailure } from "../application/company-api";
import type { Result } from "../domain/result";
import type { Workflow } from "../domain/workflow";
import type { LaunchCatalogue } from "./workflow-runs-provider";
import {
  LAUNCH_EMPTY_TASKS,
  launchChoices,
  launchRecap,
  workflowFailureMessage,
  type TaskChoice,
} from "./workflow-launch-view";

type Catalogue =
  | { readonly status: "loading" }
  | { readonly status: "error"; readonly message: string }
  | ({ readonly status: "ready" } & LaunchCatalogue);

const radioRow =
  "flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-[#D4D4DE] bg-white px-3 py-2 text-sm has-[:checked]:border-[#4F46E5] has-[:checked]:bg-[#EEF2FF] has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-70";

/**
 * « Confier à un workflow… » : le workflow (désactivé avec sa raison s'il n'est pas lançable), la tâche
 * (quand on vient de la boutique), puis le récapitulatif des étapes et de leurs agents avant de confirmer.
 * Le lancement ne demande aucun agent : chaque étape a déjà le sien. Le refus du serveur s'affiche en bas.
 */
export function WorkflowLaunchDialog({
  task,
  tasks,
  workflowId,
  loadCatalogue,
  pending,
  error,
  onLaunch,
  onClose,
}: {
  /** La tâche à confier (depuis le tableau) ; absente : on la choisit parmi `tasks`. */
  task: { readonly id: Id; readonly title: string } | null;
  tasks: readonly TaskChoice[];
  /** Le workflow déjà choisi (depuis la boutique) ; absent : on le choisit. */
  workflowId: string | null;
  /** Les workflows et les agents de l'entreprise (même source que la carte de la boutique). */
  loadCatalogue: () => Promise<Result<LaunchCatalogue, CompanyApiFailure>>;
  pending: boolean;
  error: string | null;
  onLaunch: (taskId: Id, workflow: Workflow) => void;
  onClose: () => void;
}) {
  const uid = useId();
  const [catalogue, setCatalogue] = useState<Catalogue>({ status: "loading" });
  const [chosenTask, setChosenTask] = useState<Id | null>(task?.id ?? null);
  const [chosenWorkflow, setChosenWorkflow] = useState<string | null>(workflowId);

  useEffect(() => {
    let active = true;
    void loadCatalogue().then((result) => {
      if (!active) return;
      setCatalogue(
        result.ok
          ? { status: "ready", ...result.value }
          : { status: "error", message: workflowFailureMessage(result.error) },
      );
    });
    return () => {
      active = false;
    };
  }, [loadCatalogue]);

  const workflows = useMemo(
    () => (catalogue.status === "ready" ? catalogue.workflows : []),
    [catalogue],
  );
  const agents = useMemo(() => (catalogue.status === "ready" ? catalogue.agents : []), [catalogue]);
  const choices = useMemo(() => launchChoices(workflows, agents), [workflows, agents]);
  const selected = workflows.find((workflow) => workflow.id === chosenWorkflow) ?? null;
  const selectedChoice = choices.find((choice) => choice.id === chosenWorkflow) ?? null;
  const recap = selected ? launchRecap(selected, agents) : null;
  const canLaunch =
    catalogue.status === "ready" &&
    selected !== null &&
    selectedChoice?.launchable === true &&
    chosenTask !== null;
  const taskTitle = task?.title ?? tasks.find((candidate) => candidate.id === chosenTask)?.title;

  return (
    <SubDialog
      title={task ? `Confier « ${task.title} » à un workflow` : "Utiliser un workflow"}
      onClose={onClose}
      closeBlocked={pending}
      initialFocus="input:not(:disabled)"
      width="36rem"
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (canLaunch && selected && chosenTask) onLaunch(chosenTask, selected);
        }}
      >
        {!task && (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-bold">Quelle tâche lui confier ?</legend>
            {tasks.length === 0 ? (
              <p className="text-sm text-[#4B4A55]">{LAUNCH_EMPTY_TASKS}</p>
            ) : (
              tasks.map((choice) => (
                <label key={choice.id} className={radioRow}>
                  <input
                    type="radio"
                    name={`${uid}-task`}
                    value={choice.id}
                    checked={chosenTask === choice.id}
                    onChange={() => setChosenTask(choice.id)}
                    className={`mt-0.5 size-4 shrink-0 ${FOCUS_RING}`}
                  />
                  <span className="min-w-0 break-words">
                    <strong>{choice.title}</strong>
                    <span className="block text-xs text-[#4B4A55]">{choice.column}</span>
                  </span>
                </label>
              ))
            )}
          </fieldset>
        )}

        {workflowId === null && (
          <fieldset className="flex flex-col gap-2" aria-describedby={`${uid}-workflow-hint`}>
            <legend className="mb-1 text-sm font-bold">Quel workflow ?</legend>
            {catalogue.status === "loading" && (
              <p role="status" className="text-sm text-[#4B4A55]">
                Chargement des workflows…
              </p>
            )}
            {catalogue.status === "error" && (
              <p role="alert" className="text-sm font-medium text-red-800">
                Les workflows n&apos;ont pas pu être chargés. {catalogue.message}
              </p>
            )}
            {choices.map((choice) => (
              <label key={choice.id} className={radioRow}>
                <input
                  type="radio"
                  name={`${uid}-workflow`}
                  value={choice.id}
                  disabled={!choice.launchable}
                  checked={chosenWorkflow === choice.id}
                  aria-describedby={choice.reason ? `${uid}-reason-${choice.id}` : undefined}
                  onChange={() => setChosenWorkflow(choice.id)}
                  className={`mt-0.5 size-4 shrink-0 ${FOCUS_RING}`}
                />
                <span className="min-w-0 break-words">
                  <strong>{choice.name}</strong>
                  <span className="block text-xs text-[#4B4A55]">{choice.summary}</span>
                  {choice.reason && (
                    <span
                      id={`${uid}-reason-${choice.id}`}
                      className="mt-0.5 block text-xs font-bold text-amber-900"
                    >
                      {choice.reason}
                    </span>
                  )}
                </span>
              </label>
            ))}
            <p id={`${uid}-workflow-hint`} className="sr-only">
              Un workflow à réparer ou par défaut ne peut pas être lancé.
            </p>
          </fieldset>
        )}

        {workflowId !== null && catalogue.status === "loading" && (
          <p role="status" className="text-sm text-[#4B4A55]">
            Chargement du workflow…
          </p>
        )}
        {workflowId !== null && catalogue.status === "error" && (
          <p role="alert" className="text-sm font-medium text-red-800">
            Le workflow n&apos;a pas pu être chargé. {catalogue.message}
          </p>
        )}

        {recap && selectedChoice?.launchable && (
          <section aria-labelledby={`${uid}-recap`} className="flex flex-col gap-2">
            <h3 id={`${uid}-recap`} className="text-sm font-bold">
              Ce qui va se passer avec « {recap.name} »
            </h3>
            <ol className="flex flex-col gap-1.5">
              {recap.steps.map((step) => (
                <li
                  key={step.position}
                  className="flex flex-wrap items-baseline gap-x-2 rounded-lg bg-[#F5F3EF] px-3 py-1.5 text-sm"
                >
                  <strong className="min-w-0 break-words">
                    {step.position}. {step.title}
                  </strong>
                  <span className="text-xs text-[#4B4A55]">{step.kind}</span>
                  <span className="ml-auto text-xs font-bold">{step.agent}</span>
                </li>
              ))}
            </ol>
            <p className="text-xs text-[#4B4A55]">{recap.loops}</p>
          </section>
        )}
        {workflowId !== null && selected && selectedChoice && !selectedChoice.launchable && (
          <p role="alert" className="text-sm font-medium text-amber-900">
            {selectedChoice.reason}
          </p>
        )}

        {error && (
          <p
            role="alert"
            className="rounded-xl bg-red-50 px-3 py-2 text-sm font-medium text-red-800"
          >
            {error}
          </p>
        )}

        <div className="flex flex-wrap justify-end gap-2 border-t border-[#E6E3DC] pt-3">
          <button
            type="button"
            disabled={pending}
            onClick={onClose}
            className={`min-h-11 rounded-xl border border-[#D4D4DE] bg-white px-5 text-sm font-extrabold enabled:hover:bg-zinc-100 disabled:opacity-50 ${FOCUS_RING}`}
          >
            Annuler
          </button>
          <button
            type="submit"
            disabled={pending || !canLaunch}
            aria-label={taskTitle ? `Lancer le workflow sur « ${taskTitle} »` : undefined}
            className={`min-h-11 rounded-xl bg-[#4F46E5] px-5 text-sm font-extrabold text-white enabled:hover:bg-[#4338CA] disabled:opacity-50 ${FOCUS_RING}`}
          >
            {pending ? "Lancement…" : "Lancer le workflow"}
          </button>
        </div>
      </form>
    </SubDialog>
  );
}
