"use client";

import { BUTTON } from "@/shared/ui/button";
import { FIELD_CLASS, FieldError } from "./choice-group";
import {
  choosableWorkflows,
  EMPTY_WORKFLOWS,
  optionLabel,
  type WorkflowOption,
} from "./routine-workflow-options";

/** La liste des workflows vue de l'éditeur : en lecture, en échec ou connue. */
export type WorkflowCatalogue =
  | { readonly status: "loading" }
  | { readonly status: "error" }
  | { readonly status: "ready"; readonly options: readonly WorkflowOption[] };

/**
 * Choix du workflow d'une routine (#235) : la liste (un workflow qui ne peut pas se lancer n'est pas
 * sélectionnable), l'aperçu de ses étapes avec leur agent, l'avertissement s'il est à réparer, et l'état
 * vide qui mène à la création.
 */
export function RoutineWorkflowField({
  uid,
  catalogue,
  value,
  error,
  disabled,
  onChange,
  onRetry,
  onOpenWorkflows,
}: {
  uid: string;
  catalogue: WorkflowCatalogue;
  value: string;
  error: string | undefined;
  disabled: boolean;
  onChange: (workflowId: string) => void;
  onRetry: () => void;
  /** Ouvre la fenêtre « Workflows » (la saisie de la routine est quittée). */
  onOpenWorkflows?: (() => void) | undefined;
}) {
  const errorId = `${uid}-assignee-error`;
  if (catalogue.status === "loading") {
    return (
      <p role="status" className="text-sm text-muted">
        Chargement des workflows…
      </p>
    );
  }
  if (catalogue.status === "error") {
    return (
      <div role="alert" className="flex flex-col items-start gap-2 text-sm">
        <p className="font-medium text-warning">Les workflows n&apos;ont pas pu être chargés.</p>
        <button type="button" onClick={onRetry} className={BUTTON.secondary}>
          Réessayer
        </button>
      </div>
    );
  }

  const openWorkflows = (label: string) =>
    onOpenWorkflows && (
      <button
        type="button"
        disabled={disabled}
        onClick={onOpenWorkflows}
        className={`${BUTTON.discrete} self-start`}
      >
        {label}
      </button>
    );
  const choices = choosableWorkflows(catalogue.options, value);
  if (choices.length === 0) {
    return (
      <div>
        <div className="flex flex-col gap-1 rounded-xl bg-surface2 px-3 py-3 text-sm">
          <p className="font-bold">{EMPTY_WORKFLOWS.title}</p>
          <p className="text-muted">{EMPTY_WORKFLOWS.message}</p>
          {openWorkflows(EMPTY_WORKFLOWS.action)}
        </div>
        <FieldError id={errorId} message={error} />
      </div>
    );
  }

  const selected = choices.find((option) => option.id === value);
  const problem = selected?.problem;
  return (
    <div className="flex flex-col gap-2">
      <div>
        <label htmlFor={`${uid}-workflow`} className="mb-1 block text-sm font-bold">
          Workflow
        </label>
        <select
          id={`${uid}-workflow`}
          value={selected ? value : ""}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(event) => onChange(event.target.value)}
          className={FIELD_CLASS}
        >
          <option value="">Choisir…</option>
          {choices.map((option) => (
            <option
              key={option.id}
              value={option.id}
              disabled={option.problem !== null && option.id !== value}
            >
              {optionLabel(option)}
            </option>
          ))}
        </select>
        <FieldError id={errorId} message={error} />
      </div>
      {/* Annonce l'aperçu à chaque choix. */}
      <div aria-live="polite" className="flex flex-col gap-2">
        {problem && (
          <div className="flex flex-col gap-1 rounded-xl border border-warning bg-warning/10 px-3 py-2 text-sm text-warning">
            <p className="font-bold">
              <span aria-hidden="true">⚠ </span>
              {problem.title}
            </p>
            <p className="break-words">{problem.message}</p>
          </div>
        )}
        {selected && (
          <div className="rounded-xl bg-surface2 px-3 py-2 text-sm">
            <p id={`${uid}-steps`} className="text-xs font-bold">
              Étapes du workflow « {selected.name} » ({selected.steps.length})
            </p>
            <ol aria-labelledby={`${uid}-steps`} className="mt-1 flex flex-col gap-1">
              {selected.steps.map((step) => (
                <li key={step.number} className="flex items-baseline gap-2">
                  <span className="font-bold text-accent">{step.number}.</span>
                  <span className="min-w-0 flex-1 font-semibold break-words">{step.title}</span>
                  <span className={step.broken ? "text-xs text-warning" : "text-xs text-muted"}>
                    {step.agent}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
      {problem && openWorkflows("Ouvrir les workflows")}
    </div>
  );
}
