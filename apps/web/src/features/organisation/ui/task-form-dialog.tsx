"use client";

import { useId, useState, type FormEvent } from "react";
import type { Id } from "@open-space/shared/domain";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { SubDialog } from "@/shared/ui/sub-dialog";
import type { Office } from "../domain/office";
import { AgentChoiceList } from "./agent-choice-list";
import { CEO_OPTION } from "./ceo-view";
import type { AgentChoice } from "./task-assign-view";
import {
  TASK_DESCRIPTION_MAX,
  TASK_TITLE_MAX,
  checkTaskForm,
  officeProjectNotice,
  type TaskFormErrors,
} from "./task-form-view";

const field =
  "min-h-11 w-full rounded-xl border border-[#8E8EA0] bg-white px-3 py-2 text-sm text-[#1C1B22] aria-[invalid=true]:border-[#B91C1C] " +
  FOCUS_RING;

export interface TaskFormSubmission {
  readonly title: string;
  readonly description: string;
  readonly officeId: Id;
  /** Absent : la tâche est mise dans le Backlog. */
  readonly agentId?: Id;
  /** « Laisser le CEO décider » : la tâche est confiée au CEO, qui choisit l'agent (le bureau est alors le sien). */
  readonly ceo?: true;
}

/**
 * Formulaire « Nouvelle tâche » (titre, ce qu'il faut faire, bureau) avec « Mettre dans le Backlog » ou
 * « Confier à un agent… » (le choix de l'agent suit, la tâche naît directement À faire), ou « Modifier
 * la tâche » (titre et description). La saisie est vérifiée avec les règles du domaine ; le refus de
 * l'API s'affiche sous le formulaire (`role="alert"`).
 */
export function TaskFormDialog({
  mode,
  offices,
  initial,
  choicesFor,
  ceo = null,
  pending,
  error,
  onSubmit,
  onClose,
}: {
  mode: "create" | "edit";
  offices: readonly Office[];
  initial: { title: string; description: string; officeId: Id };
  /** Agents proposés pour un bureau (libres ou occupés). */
  choicesFor: (officeId: Id) => readonly AgentChoice[];
  /** Le CEO existe : « Laisser le CEO décider » est proposé en premier ; `null` : pas d'option. */
  ceo?: { autoAssign: boolean; onAutoAssignChange: (enabled: boolean) => void } | null;
  pending: boolean;
  /** Refus de l'API (ou de la saisie) à afficher. */
  error: string | null;
  onSubmit: (submission: TaskFormSubmission) => void;
  onClose: () => void;
}) {
  const uid = useId();
  const [title, setTitle] = useState(initial.title);
  const [description, setDescription] = useState(initial.description);
  const [officeId, setOfficeId] = useState(initial.officeId);
  const [errors, setErrors] = useState<TaskFormErrors>({});
  const [step, setStep] = useState<"form" | "agent">("form");

  const validated = () => {
    const checked = checkTaskForm({ title, description, officeId });
    if (!checked.ok) {
      setErrors(checked.error);
      return null;
    }
    setErrors({});
    return checked.value;
  };

  const toBacklog = (event?: FormEvent) => {
    event?.preventDefault();
    const values = validated();
    if (values) onSubmit(values);
  };

  const chooseAgent = () => {
    if (validated()) setStep("agent");
  };

  const choices = choicesFor(officeId);
  const office = offices.find((candidate) => candidate.id === officeId);
  const projectNotice = officeProjectNotice(office);
  const heading =
    step === "agent"
      ? "À qui la confier ?"
      : mode === "edit"
        ? "Modifier la tâche"
        : "Nouvelle tâche";

  return (
    <SubDialog title={heading} onClose={onClose} closeBlocked={pending}>
      {step === "agent" ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-[#4B4A55]">
            « {title.trim()} » · Agents du {office?.name ?? "bureau"}
          </p>
          {ceo && (
            <div className="flex flex-col gap-1">
              <button
                type="button"
                data-autofocus=""
                disabled={pending}
                onClick={() => {
                  const values = validated();
                  if (values) onSubmit({ ...values, ceo: true });
                }}
                className={`flex min-h-12 items-center gap-3 rounded-xl border border-[#6366F1] bg-[#EEF2FF] px-3 py-2 text-left disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS_RING}`}
              >
                <span
                  aria-hidden="true"
                  className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[#4F46E5] text-sm font-bold text-white"
                >
                  ★
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-bold">{CEO_OPTION.label}</span>
                  <span className="block text-xs text-[#4B4A55]">{CEO_OPTION.detail}</span>
                </span>
              </button>
              <label className="flex min-h-11 items-center gap-2 px-1 text-xs text-[#34333D]">
                <input
                  type="checkbox"
                  checked={ceo.autoAssign}
                  disabled={pending}
                  onChange={(event) => ceo.onAutoAssignChange(event.target.checked)}
                  className={`size-5 ${FOCUS_RING}`}
                />
                Laisser le CEO confier directement, sans me demander
              </label>
            </div>
          )}
          {choices.length === 0 ? (
            <p className="rounded-xl bg-[#FFFBEB] px-3 py-2 text-sm text-[#78350F]">
              Aucun agent dans ce bureau : embauchez-en un depuis la Boutique, ou mettez la tâche
              dans le Backlog.
            </p>
          ) : (
            <AgentChoiceList
              choices={choices}
              label="Agents du bureau"
              disabled={pending}
              autoFocus={!ceo}
              onChoose={(agentId) => {
                const values = validated();
                if (values) onSubmit({ ...values, agentId });
              }}
            />
          )}
          {error && (
            <p
              role="alert"
              className="rounded-xl bg-red-50 px-3 py-2 text-sm font-medium text-red-800"
            >
              {error}
            </p>
          )}
          <button
            type="button"
            disabled={pending}
            onClick={() => setStep("form")}
            className={`min-h-11 self-start rounded-xl px-3 text-sm font-bold text-[#4338CA] underline ${FOCUS_RING}`}
          >
            ← Retour à la tâche
          </button>
        </div>
      ) : (
        <form onSubmit={toBacklog} noValidate className="flex flex-col gap-4">
          <div>
            <label htmlFor={`${uid}-title`} className="mb-1 block text-sm font-bold">
              Titre
            </label>
            <input
              id={`${uid}-title`}
              value={title}
              maxLength={TASK_TITLE_MAX}
              aria-invalid={errors.title ? true : undefined}
              aria-describedby={errors.title ? `${uid}-title-error` : undefined}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Ex. : Page « Tarifs » avec trois offres"
              className={field}
            />
            {errors.title && (
              <p
                id={`${uid}-title-error`}
                role="alert"
                className="mt-1 text-sm font-medium text-red-800"
              >
                {errors.title}
              </p>
            )}
          </div>
          <div>
            <label htmlFor={`${uid}-description`} className="mb-1 block text-sm font-bold">
              Ce qu&apos;il faut faire
            </label>
            <textarea
              id={`${uid}-description`}
              value={description}
              maxLength={TASK_DESCRIPTION_MAX}
              rows={4}
              aria-invalid={errors.description ? true : undefined}
              aria-describedby={errors.description ? `${uid}-description-error` : undefined}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Décrivez le résultat attendu, avec autant de détails que vous voulez."
              className={`${field} resize-y`}
            />
            {errors.description && (
              <p
                id={`${uid}-description-error`}
                role="alert"
                className="mt-1 text-sm font-medium text-red-800"
              >
                {errors.description}
              </p>
            )}
          </div>
          {mode === "create" && (
            <div>
              <label htmlFor={`${uid}-office`} className="mb-1 block text-sm font-bold">
                Bureau
              </label>
              <select
                id={`${uid}-office`}
                value={officeId}
                aria-invalid={errors.officeId ? true : undefined}
                onChange={(event) => setOfficeId(event.target.value)}
                className={field}
              >
                {offices.map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>
                    {candidate.name}
                  </option>
                ))}
              </select>
              {projectNotice && (
                <p role="status" className="mt-1 text-sm font-medium text-amber-800">
                  {projectNotice}
                </p>
              )}
              {errors.officeId && (
                <p role="alert" className="mt-1 text-sm font-medium text-red-800">
                  {errors.officeId}
                </p>
              )}
            </div>
          )}
          {error && (
            <p
              role="alert"
              className="rounded-xl bg-red-50 px-3 py-2 text-sm font-medium text-red-800"
            >
              {error}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            {mode === "create" ? (
              <>
                <button
                  type="submit"
                  disabled={pending}
                  className={`min-h-11 rounded-xl border border-[#D4D4DE] bg-white px-4 text-sm font-extrabold enabled:hover:bg-zinc-100 disabled:opacity-50 ${FOCUS_RING}`}
                >
                  Mettre dans le Backlog
                </button>
                <button
                  type="button"
                  disabled={pending}
                  onClick={chooseAgent}
                  className={`min-h-11 rounded-xl bg-[#4F46E5] px-4 text-sm font-extrabold text-white enabled:hover:bg-[#4338CA] disabled:opacity-50 ${FOCUS_RING}`}
                >
                  Confier à un agent…
                </button>
              </>
            ) : (
              <button
                type="submit"
                disabled={pending}
                className={`min-h-11 rounded-xl bg-[#4F46E5] px-4 text-sm font-extrabold text-white enabled:hover:bg-[#4338CA] disabled:opacity-50 ${FOCUS_RING}`}
              >
                Enregistrer
              </button>
            )}
          </div>
        </form>
      )}
    </SubDialog>
  );
}
