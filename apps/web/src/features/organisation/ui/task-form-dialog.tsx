"use client";

import { useId, useMemo, useState, type FormEvent } from "react";
import type { Id } from "@open-space/shared/domain";
import { BUTTON } from "@/shared/ui/button";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { SubDialog } from "@/shared/ui/sub-dialog";
import type { Office } from "../domain/office";
import { AssigneeChoices } from "./assignee-choices";
import type { GroupChoice } from "./agent-groups-view";
import { CEO_OPTION } from "./ceo-view";
import { ChoiceGroup } from "./choice-group";
import { RoutineLinkButton } from "./routine-link-button";
import { CreatedTasksList, TaskOriginNote } from "./agent-origin";
import type { CreatedTaskItem, TaskOriginView } from "./agent-origin-view";
import {
  emptyRoutineForm,
  withScheduleKind,
  type RoutineFormErrors,
  type RoutineFormValues,
  type ScheduleChoice,
} from "./routine-form-view";
import { RoutinePreviewPanel } from "./routine-preview-panel";
import { useRoutinePreview } from "./use-routine-preview";
import { RoutineScheduleFields } from "./routine-schedule-fields";
import type { AgentChoice } from "./task-assign-view";
import {
  TASK_DESCRIPTION_MAX,
  TASK_TITLE_MAX,
  checkTaskForm,
  officeProjectNotice,
  scheduleKindFor,
  whenActions,
  WHEN_CHOICES,
  type TaskFormErrors,
  type WhenChoice,
} from "./task-form-view";

const field =
  "min-h-11 w-full rounded-xl border border-line-strong bg-night px-3 py-2 text-sm text-ink aria-[invalid=true]:border-danger " +
  FOCUS_RING;

export interface TaskFormSubmission {
  readonly title: string;
  readonly description: string;
  readonly officeId: Id;
  /** Absent : la tâche est mise dans le Backlog. */
  readonly agentId?: Id;
  /** Confiée à un groupe (#416) : le premier membre libre la prend. Jamais avec `agentId`. */
  readonly groupId?: Id;
  /** « Laisser le CEO décider » : la tâche est confiée au CEO, qui choisit l'agent (le bureau est alors le sien). */
  readonly ceo?: true;
  /**
   * « À une date » ou « Régulièrement » : la tâche est une routine (#122). Les valeurs portent le planning
   * et le fuseau ; le titre, la consigne et le bureau sont ceux du formulaire, le destinataire est
   * `agentId` ou `ceo`.
   */
  readonly schedule?: RoutineFormValues;
}

const REGULAR_KINDS: readonly ScheduleChoice[] = ["daily", "weekly", "monthly", "cron"];

/**
 * Formulaire « Nouvelle tâche » (titre, ce qu'il faut faire, bureau) avec « Mettre dans le Backlog » ou
 * « Confier à… » (le choix du groupe ou de l'agent suit, la tâche naît directement À faire), ou « Modifier
 * la tâche » (titre et description). La saisie est vérifiée avec les règles du domaine ; le refus de
 * l'API s'affiche sous le formulaire (`role="alert"`).
 */
export function TaskFormDialog({
  mode,
  offices,
  initial,
  choicesFor,
  groupsFor = () => [],
  groupsUnavailable = false,
  assignee = null,
  ceo = null,
  routines = null,
  preset = null,
  routineLink = null,
  origin = null,
  createdTasks = [],
  onOpenSource,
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
  /** Groupes proposés pour un bureau (#416). */
  groupsFor?: (officeId: Id) => readonly GroupChoice[];
  groupsUnavailable?: boolean;
  /** « Modifier la tâche » : à qui elle est confiée (« Groupe Développeurs »). */
  assignee?: string | null;
  /** Le CEO existe : « Laisser le CEO décider » est proposé en premier ; `null` : pas d'option. */
  ceo?: { autoAssign: boolean; onAutoAssignChange: (enabled: boolean) => void } | null;
  /** Les routines sont disponibles : le choix « Quand ? » est proposé à la création (fuseau par défaut). */
  routines?: { timeZone: string } | null;
  /** Création depuis une discussion (#405) : agent et bureau fixés, une seule confirmation. */
  preset?: { agentId: Id; agentName: string; truncated: boolean } | null;
  /** « Modifier la tâche » d'une tâche issue d'une routine : lien vers elle (#122). */
  routineLink?: { routineId: string; label: string; onOpen: () => void } | null;
  /** « Modifier la tâche » d'une tâche créée par un agent : l'origine et le lien vers la source (#212). */
  origin?: TaskOriginView | null;
  /** Tâches créées par un agent pendant cette tâche (#212). */
  createdTasks?: readonly CreatedTaskItem[];
  onOpenSource?: (taskId: string) => void;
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
  // « Quand ? » (#122) : le « maintenant » du réglage est pris à l'ouverture.
  const [now] = useState(() => Date.now());
  const [when, setWhen] = useState<WhenChoice>("asap");
  const [schedule, setSchedule] = useState<RoutineFormValues>(() =>
    emptyRoutineForm({ now, timeZone: routines?.timeZone ?? "UTC", officeId: initial.officeId }),
  );
  const [scheduleErrors, setScheduleErrors] = useState<RoutineFormErrors>({});
  const scheduled = mode === "create" && routines !== null && whenActions(when).scheduled;
  const routineValues: RoutineFormValues = { ...schedule, title, description, officeId };
  const previewContext = useMemo(
    () => ({ now, agents: [], ceoOfficeId: null, existing: null }),
    [now],
  );
  const preview = useRoutinePreview(schedule, previewContext);

  const chooseWhen = (next: WhenChoice) => {
    setWhen(next);
    setScheduleErrors({});
    setSchedule((current) =>
      withScheduleKind(current, scheduleKindFor(next, current.scheduleKind), now),
    );
  };

  const validated = () => {
    const checked = checkTaskForm({ title, description, officeId });
    if (!checked.ok) {
      setErrors(checked.error);
      return null;
    }
    setErrors({});
    if (scheduled && preview.status === "incomplete") {
      setScheduleErrors({ schedule: preview.message });
      return null;
    }
    setScheduleErrors({});
    return checked.value;
  };

  /** Valeurs à envoyer : une tâche, ou — « Quand ? » programmé — une routine. */
  const withSchedule = <T extends object>(values: T): T & { schedule?: RoutineFormValues } =>
    scheduled ? { ...values, schedule: routineValues } : values;

  const toBacklog = (event?: FormEvent) => {
    event?.preventDefault();
    const values = validated();
    if (values) onSubmit(preset ? { ...values, agentId: preset.agentId } : values);
  };

  const chooseAgent = () => {
    if (validated()) setStep("agent");
  };

  const choices = choicesFor(officeId);
  const groups = groupsFor(officeId);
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
          <p className="text-sm text-muted">
            « {title.trim()} » · Agents du {office?.name ?? "bureau"}
            {scheduled && preview.status === "ready" && (
              <>
                <br />
                {preview.summary}
                {preview.approximateTime ? ` · ${preview.approximateTime}` : ""}
              </>
            )}
          </p>
          {ceo && (
            <div className="flex flex-col gap-1">
              <button
                type="button"
                data-autofocus=""
                disabled={pending}
                onClick={() => {
                  const values = validated();
                  if (values) onSubmit(withSchedule({ ...values, ceo: true as const }));
                }}
                className={`flex min-h-12 items-center gap-3 rounded-xl border border-accent bg-accent/10 px-3 py-2 text-left disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS_RING}`}
              >
                <span
                  aria-hidden="true"
                  className="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent text-sm font-bold text-on-accent"
                >
                  ★
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-bold">{CEO_OPTION.label}</span>
                  <span className="block text-xs text-muted">{CEO_OPTION.detail}</span>
                </span>
              </button>
              {!scheduled && (
                <label className="flex min-h-11 items-center gap-2 px-1 text-xs text-ink">
                  <input
                    type="checkbox"
                    checked={ceo.autoAssign}
                    disabled={pending}
                    onChange={(event) => ceo.onAutoAssignChange(event.target.checked)}
                    className={`size-5 ${FOCUS_RING}`}
                  />
                  Laisser le CEO confier directement, sans me demander
                </label>
              )}
            </div>
          )}
          {scheduled && groups.length > 0 && (
            <p className="text-sm text-muted">
              Une tâche programmée se confie à un agent, pas à un groupe.
            </p>
          )}
          <AssigneeChoices
            groups={scheduled ? [] : groups}
            groupsUnavailable={groupsUnavailable && !scheduled}
            choices={choices}
            empty={
              choices.length === 0
                ? "Aucun agent dans ce bureau : embauchez-en un depuis la Boutique, ou mettez la tâche dans la boîte à idées."
                : null
            }
            disabled={pending}
            autoFocus={!ceo}
            onChoose={(agentId) => {
              const values = validated();
              if (values) onSubmit(withSchedule({ ...values, agentId }));
            }}
            onChooseGroup={(groupId) => {
              const values = validated();
              if (values) onSubmit({ ...values, groupId });
            }}
          />
          {error && (
            <p
              role="alert"
              className="rounded-xl bg-danger/10 px-3 py-2 text-sm font-medium text-danger"
            >
              {error}
            </p>
          )}
          <button
            type="button"
            disabled={pending}
            onClick={() => setStep("form")}
            className={`min-h-11 self-start rounded-xl px-3 text-sm font-bold text-accent underline ${FOCUS_RING}`}
          >
            ← Retour à la tâche
          </button>
        </div>
      ) : (
        <form onSubmit={toBacklog} noValidate className="flex flex-col gap-4">
          {preset && (
            <div className="flex flex-col gap-1 text-sm text-muted">
              <p className="font-bold text-ink">Assignée à {preset.agentName}</p>
              <p>
                Préremplie depuis votre discussion. Rien n&apos;est créé sans votre confirmation.
              </p>
              {preset.truncated && (
                <p className="font-medium text-warning">
                  Texte coupé à la limite du formulaire : relisez-le.
                </p>
              )}
              {projectNotice && <p className="font-medium text-warning">{projectNotice}</p>}
            </div>
          )}
          {assignee && (
            <p className="text-sm text-muted">
              Confiée à : <span className="font-bold text-ink">{assignee}</span>
            </p>
          )}
          {routineLink && (
            <RoutineLinkButton label={routineLink.label} onOpen={routineLink.onOpen} />
          )}
          {origin && onOpenSource && <TaskOriginNote origin={origin} onOpenSource={onOpenSource} />}
          {createdTasks.length > 0 && (
            <section aria-labelledby={`${uid}-created`} className="flex flex-col gap-1">
              <h3 id={`${uid}-created`} className="text-sm font-bold">
                Tâches créées ({createdTasks.length})
              </h3>
              <CreatedTasksList items={createdTasks} labelledBy={`${uid}-created`} />
            </section>
          )}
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
                className="mt-1 text-sm font-medium text-danger"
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
                className="mt-1 text-sm font-medium text-danger"
              >
                {errors.description}
              </p>
            )}
          </div>
          {mode === "create" && !preset && (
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
                <p role="status" className="mt-1 text-sm font-medium text-warning">
                  {projectNotice}
                </p>
              )}
              {errors.officeId && (
                <p role="alert" className="mt-1 text-sm font-medium text-danger">
                  {errors.officeId}
                </p>
              )}
            </div>
          )}
          {mode === "create" && !preset && routines && (
            <div className="flex flex-col gap-3">
              <ChoiceGroup
                legend="Quand ?"
                name={`${uid}-when`}
                choices={WHEN_CHOICES}
                value={when}
                disabled={pending}
                onChange={chooseWhen}
              />
              {scheduled && (
                <>
                  <RoutineScheduleFields
                    uid={`${uid}-schedule`}
                    values={schedule}
                    errors={scheduleErrors}
                    legend="Répéter"
                    kinds={when === "date" ? ["once"] : REGULAR_KINDS}
                    now={now}
                    disabled={pending}
                    onChange={setSchedule}
                  />
                  <RoutinePreviewPanel preview={preview} headingId={`${uid}-preview`} />
                </>
              )}
            </div>
          )}
          {error && (
            <p
              role="alert"
              className="rounded-xl bg-danger/10 px-3 py-2 text-sm font-medium text-danger"
            >
              {error}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            {preset ? (
              <>
                <button
                  type="button"
                  disabled={pending}
                  onClick={onClose}
                  className={BUTTON.secondary}
                >
                  Annuler
                </button>
                <button type="submit" disabled={pending} className={BUTTON.primary}>
                  Créer la tâche
                </button>
              </>
            ) : mode === "create" ? (
              <>
                {!scheduled && (
                  <button type="submit" disabled={pending} className={BUTTON.discrete}>
                    Mettre dans la boîte à idées
                  </button>
                )}
                <button
                  type="button"
                  disabled={pending}
                  onClick={chooseAgent}
                  className={BUTTON.primary}
                >
                  Confier à…
                </button>
              </>
            ) : (
              <button type="submit" disabled={pending} className={BUTTON.primary}>
                Enregistrer
              </button>
            )}
          </div>
        </form>
      )}
    </SubDialog>
  );
}
