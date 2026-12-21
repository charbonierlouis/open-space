"use client";

import { useId, useMemo, useRef, useState, type FormEvent } from "react";
import type { Id } from "@open-space/shared/domain";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { SubDialog } from "@/shared/ui/sub-dialog";
import type { RoutineListing } from "../application/routine-api";
import type { Result } from "../domain/result";
import { MAX_TASK_DESCRIPTION_LENGTH, MAX_TASK_TITLE_LENGTH } from "../domain/task";
import { ChoiceGroup, FIELD_CLASS, FieldError } from "./choice-group";
import {
  ASSIGNEE_HINT,
  END_CHOICES,
  MISSED_POLICY_CHOICES,
  PREVIOUS_RUN_POLICY,
  assigneeOptions,
  assigneeValue,
  emptyRoutineForm,
  formFromRoutine,
  withAssignee,
  withEndChoice,
  withOffice,
  type EndChoice,
  type RoutineFormContext,
  type RoutineFormValues,
} from "./routine-form-view";
import { RoutinePreviewPanel } from "./routine-preview-panel";
import { RoutineScheduleFields } from "./routine-schedule-fields";
import type { RoutineSaveError } from "./routine-save";
import { useRoutinePreview } from "./use-routine-preview";

const outlined = `min-h-11 rounded-xl border border-[#D4D4DE] bg-white px-4 text-sm font-bold text-[#1C1B22] enabled:hover:bg-zinc-100 disabled:opacity-50 ${FOCUS_RING}`;

/**
 * Fenêtre « Nouvelle routine » (aussi « Modifier ») : titre et consigne, destinataire (un agent, le CEO
 * ou un workflow), planning avec fuseau, aperçu des trois prochaines exécutions pendant le réglage,
 * fin facultative et politique si l'ordinateur était éteint. La saisie est vérifiée par le domaine ;
 * les refus du serveur (422 avec son champ) sont replacés sur le champ concerné.
 */
export function RoutineEditorDialog({
  editing,
  agents,
  workflows,
  offices,
  timeZone,
  defaultOfficeId,
  contextFor,
  onSave,
  onRunNow,
  onDelete,
  onClose,
}: {
  editing: RoutineListing | null;
  agents: readonly { id: Id; name: string; role: string; officeId: Id }[];
  workflows: readonly { id: string; name: string }[];
  offices: readonly { id: Id; name: string; kind: string }[];
  timeZone: string;
  defaultOfficeId: Id;
  contextFor: (existing: RoutineListing | null) => RoutineFormContext;
  onSave: (
    values: RoutineFormValues,
    existing: RoutineListing | null,
  ) => Promise<Result<RoutineListing | null, RoutineSaveError>>;
  /** « Lancer une fois pour essayer » (routine existante) ; renvoie le message à annoncer. */
  onRunNow: (routine: RoutineListing) => Promise<Result<string, string>>;
  /** « Supprimer la routine » (routine existante) : la confirmation s'ouvre à la place de l'éditeur. */
  onDelete: (routine: RoutineListing) => void;
  onClose: () => void;
}) {
  const uid = useId();
  // Le « maintenant » du réglage est pris à l'ouverture : l'aperçu ne bouge pas sous les doigts.
  const [now] = useState(() => Date.now());
  const [values, setValues] = useState<RoutineFormValues>(() =>
    editing
      ? formFromRoutine(editing)
      : emptyRoutineForm({ now, timeZone, officeId: defaultOfficeId }),
  );
  const [errors, setErrors] = useState<RoutineSaveError["fields"]>({});
  const [summary, setSummary] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const form = useRef<HTMLFormElement>(null);

  const context = useMemo(() => ({ ...contextFor(editing), now }), [contextFor, editing, now]);
  const preview = useRoutinePreview(values, context);
  const set = (patch: Partial<RoutineFormValues>) =>
    setValues((current) => ({ ...current, ...patch }));

  const submit = async (event?: FormEvent, thenRun = false) => {
    event?.preventDefault();
    setPending(true);
    setInfo(null);
    const saved = await onSave(values, editing);
    if (saved.ok && thenRun && saved.value) {
      // Créée, puis lancée une fois : la routine existe et suivra son planning.
      const ran = await onRunNow(saved.value);
      setPending(false);
      if (!ran.ok) {
        setSummary(`La routine est créée, mais l'essai n'a pas pu être lancé. ${ran.error}`);
        return;
      }
      return onClose();
    }
    setPending(false);
    if (saved.ok) return onClose();
    setErrors(saved.error.fields);
    setSummary(saved.error.summary);
    // Le focus va au premier champ refusé (le formulaire défile, l'erreur est annoncée par son champ).
    queueMicrotask(() =>
      form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(),
    );
  };

  const runNow = async () => {
    if (!editing) return;
    setPending(true);
    setSummary(null);
    const ran = await onRunNow(editing);
    setPending(false);
    if (ran.ok) setInfo(ran.value);
    else setSummary(ran.error);
  };

  const endChoice: EndChoice = values.endDate === "" ? "never" : "date";
  const assigneeChoices = assigneeOptions(values, agents, workflows, context.ceoOfficeId !== null);
  const officeChoices = useMemo(() => {
    const standard = offices.filter((office) => office.kind !== "ceo");
    const current = offices.find((office) => office.id === values.officeId);
    return current && !standard.includes(current) ? [...standard, current] : standard;
  }, [offices, values.officeId]);

  const errorId = (field: string) => `${uid}-${field}-error`;
  const describe = (field: keyof typeof errors) => (errors[field] ? errorId(field) : undefined);

  return (
    <SubDialog
      title={editing ? "Modifier la routine" : "Nouvelle routine"}
      onClose={onClose}
      closeBlocked={pending}
      width="40rem"
    >
      <form ref={form} onSubmit={submit} noValidate className="flex flex-col gap-4">
        <div>
          <label htmlFor={`${uid}-title`} className="mb-1 block text-sm font-bold">
            Titre
          </label>
          <input
            id={`${uid}-title`}
            value={values.title}
            maxLength={MAX_TASK_TITLE_LENGTH}
            disabled={pending}
            placeholder="Ex. : Rapport hebdomadaire"
            aria-invalid={errors.title ? true : undefined}
            aria-describedby={describe("title")}
            onChange={(event) => set({ title: event.target.value })}
            className={FIELD_CLASS}
          />
          <FieldError id={errorId("title")} message={errors.title} />
        </div>

        <div>
          <label htmlFor={`${uid}-description`} className="mb-1 block text-sm font-bold">
            Ce qu&apos;il faut faire à chaque exécution
          </label>
          <textarea
            id={`${uid}-description`}
            value={values.description}
            maxLength={MAX_TASK_DESCRIPTION_LENGTH}
            rows={4}
            disabled={pending}
            placeholder="Décrivez le résultat attendu, comme pour une tâche."
            aria-invalid={errors.description ? true : undefined}
            aria-describedby={describe("description")}
            onChange={(event) => set({ description: event.target.value })}
            className={`${FIELD_CLASS} resize-y`}
          />
          <FieldError id={errorId("description")} message={errors.description} />
        </div>

        <div>
          <label htmlFor={`${uid}-office`} className="mb-1 block text-sm font-bold">
            Bureau
          </label>
          <select
            id={`${uid}-office`}
            value={values.officeId}
            disabled={pending}
            aria-invalid={errors.officeId ? true : undefined}
            aria-describedby={describe("officeId")}
            onChange={(event) => setValues(withOffice(values, event.target.value, agents))}
            className={FIELD_CLASS}
          >
            {officeChoices.map((office) => (
              <option key={office.id} value={office.id}>
                {office.name}
              </option>
            ))}
          </select>
          <FieldError id={errorId("officeId")} message={errors.officeId} />
        </div>

        <div>
          <label htmlFor={`${uid}-assignee`} className="mb-1 block text-sm font-bold">
            Confier à
          </label>
          <select
            id={`${uid}-assignee`}
            value={assigneeValue(values)}
            disabled={pending}
            aria-invalid={errors.assignee ? true : undefined}
            aria-describedby={`${uid}-assignee-hint${errors.assignee ? ` ${errorId("assignee")}` : ""}`}
            onChange={(event) => setValues(withAssignee(values, event.target.value))}
            className={FIELD_CLASS}
          >
            <option value="">Choisir…</option>
            {assigneeChoices.map((choice) => (
              <option key={choice.value} value={choice.value}>
                {choice.label}
              </option>
            ))}
          </select>
          <p id={`${uid}-assignee-hint`} className="mt-1 text-xs text-[#4B4A55]">
            {ASSIGNEE_HINT}
          </p>
          <FieldError id={errorId("assignee")} message={errors.assignee} />
        </div>

        <div className="flex flex-col gap-1">
          <ChoiceGroup
            legend="Si l'ordinateur était éteint à l'heure prévue"
            name={`${uid}-missed`}
            choices={MISSED_POLICY_CHOICES}
            value={values.missedPolicy}
            disabled={pending}
            describedBy={`${uid}-missed-hint`}
            onChange={(missedPolicy) => set({ missedPolicy })}
          />
          <p id={`${uid}-missed-hint`} className="text-xs text-[#4B4A55]">
            {MISSED_POLICY_CHOICES.find((choice) => choice.value === values.missedPolicy)?.detail}
          </p>
        </div>

        <div>
          <p className="mb-1 text-sm font-bold">{PREVIOUS_RUN_POLICY.legend}</p>
          <p className="flex flex-wrap items-center gap-2 text-sm">
            {PREVIOUS_RUN_POLICY.label}
            <span className="rounded-full bg-[#ECFDF5] px-2 py-0.5 text-xs font-bold text-[#065F46]">
              {PREVIOUS_RUN_POLICY.badge}
            </span>
          </p>
        </div>

        <RoutineScheduleFields
          uid={uid}
          values={values}
          errors={errors}
          now={now}
          disabled={pending}
          onChange={setValues}
        />

        <div>
          <label htmlFor={`${uid}-end-choice`} className="mb-1 block text-sm font-bold">
            Jusqu&apos;à
          </label>
          <div className="flex flex-wrap gap-2">
            <select
              id={`${uid}-end-choice`}
              value={endChoice}
              disabled={pending}
              onChange={(event) =>
                setValues(withEndChoice(values, event.target.value as EndChoice, now))
              }
              className={`${FIELD_CLASS} sm:max-w-48`}
            >
              {END_CHOICES.map((choice) => (
                <option key={choice.value} value={choice.value}>
                  {choice.label}
                </option>
              ))}
            </select>
            {endChoice === "date" && (
              <input
                type="date"
                aria-label="Date de fin"
                value={values.endDate}
                disabled={pending}
                aria-invalid={errors.endsAt ? true : undefined}
                aria-describedby={describe("endsAt")}
                onChange={(event) => set({ endDate: event.target.value })}
                className={`${FIELD_CLASS} sm:max-w-56`}
              />
            )}
          </div>
          <FieldError id={errorId("endsAt")} message={errors.endsAt} />
        </div>

        <RoutinePreviewPanel preview={preview} headingId={`${uid}-preview`} />

        {errors.form && (
          <p role="alert" className="text-sm font-medium text-red-800">
            {errors.form}
          </p>
        )}
        {summary && Object.keys(errors).length === 0 && (
          <p
            role="alert"
            className="rounded-xl bg-red-50 px-3 py-2 text-sm font-medium text-red-800"
          >
            {summary}
          </p>
        )}
        <p role="status" className={info ? "text-sm font-medium text-[#065F46]" : "sr-only"}>
          {info}
        </p>

        <div className="flex flex-wrap items-center justify-end gap-2">
          {editing && (
            <button
              type="button"
              disabled={pending}
              onClick={() => onDelete(editing)}
              className={`${outlined} mr-auto text-[#991B1B]`}
            >
              Supprimer la routine
            </button>
          )}
          <button type="button" disabled={pending} onClick={onClose} className={outlined}>
            Annuler
          </button>
          {editing ? (
            <button
              type="button"
              disabled={pending}
              onClick={() => void runNow()}
              className={outlined}
            >
              Lancer une fois pour essayer
            </button>
          ) : (
            <button
              type="button"
              disabled={pending}
              onClick={() => void submit(undefined, true)}
              className={outlined}
            >
              Créer et lancer une fois
            </button>
          )}
          <button
            type="submit"
            disabled={pending}
            className={`min-h-11 rounded-xl bg-[#4F46E5] px-4 text-sm font-extrabold text-white enabled:hover:bg-[#4338CA] disabled:opacity-50 ${FOCUS_RING}`}
          >
            {editing ? "Enregistrer" : "Créer la routine"}
          </button>
        </div>
      </form>
    </SubDialog>
  );
}
