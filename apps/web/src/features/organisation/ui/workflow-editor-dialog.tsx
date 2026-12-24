"use client";

import { BUTTON } from "@/shared/ui/button";
import { FIELD } from "@/shared/ui/surface";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { SubDialog } from "@/shared/ui/sub-dialog";
import {
  MAX_MAX_LOOPS,
  MAX_STEP_INSTRUCTIONS_LENGTH,
  MAX_STEP_TITLE_LENGTH,
  MAX_WORKFLOW_DESCRIPTION_LENGTH,
  MIN_MAX_LOOPS,
  type Workflow,
} from "../domain/workflow";
import { MAX_NAME_LENGTH } from "../domain/entity";
import type { Result } from "../domain/result";
import {
  addStep,
  canAddStep,
  canRemoveStep,
  focusAfterMove,
  focusAfterRemove,
  agentOptions,
  agentProblem,
  groupOptions,
  holderValue,
  setHolder,
  AGENT_OFFICE_HINT,
  continuationChoice,
  continuationFields,
  continuationOptions,
  editorFromWorkflow,
  emptyEditor,
  liveSchemaSource,
  moveStep,
  removeStep,
  setContinuation,
  setMaxLoops,
  stepHeading,
  updateStep,
  validateEditor,
  type EditorError,
  type EditorForm,
  type AgentChoice,
  type AgentOption,
} from "./workflow-editor-view";
import type { AgentCheck } from "../domain/workflow";
import type { AgentGroup } from "../domain/agent-group";
import type { Office } from "../domain/office";
import { groupCheckOf } from "./workflow-agents";
import { WorkflowSchema } from "./workflow-schema";

const field = FIELD;
const smallButton = BUTTON.secondary;

function FieldError({ id, message }: { id: string; message: string | null }) {
  if (!message) return null;
  return (
    <p id={id} className="mt-1 text-sm font-medium text-danger">
      {message}
    </p>
  );
}

/**
 * Fenêtre « Créer un workflow » (aussi « Modifier ») : nom, description, étapes (travail ou contrôle)
 * avec rôle, consignes et modèles, suites « Si c'est bon / Si ce n'est pas bon », nombre maximal de
 * tours. La validation est celle du domaine, rejouée à chaque changement ; l'erreur s'affiche sur
 * l'étape concernée et « Enregistrer » reste bloqué tant que le workflow est incohérent.
 */
export function WorkflowEditorDialog({
  editing,
  agents,
  isAgent,
  groups,
  offices,
  initial,
  onSave,
  onClose,
}: {
  /** Le workflow à modifier ; absent : création. */
  editing: Workflow | null;
  /** Les agents de l'entreprise, parmi lesquels on choisit celui de chaque étape. */
  agents: readonly AgentChoice[];
  isAgent: AgentCheck;
  /** Les groupes de l'entreprise (#418), proposés avant les agents ; `null` : illisibles. */
  groups: readonly AgentGroup[] | null;
  /** Pour situer chaque groupe dans son bureau. */
  offices: readonly Pick<Office, "id" | "name">[];
  /** Copie à compléter (« Dupliquer ») : l'éditeur s'ouvre dessus, sans rien d'enregistré. */
  initial: EditorForm | null;
  onSave: (form: EditorForm) => Promise<Result<unknown, EditorError>>;
  onClose: () => void;
}) {
  const uid = useId();
  const [form, setForm] = useState(() =>
    editing ? editorFromWorkflow(editing) : (initial ?? emptyEditor()),
  );
  // Les erreurs ne s'affichent en rouge qu'une fois la saisie commencée (pas sur un formulaire vierge).
  const [touched, setTouched] = useState(false);
  const [pending, setPending] = useState(false);
  const [refusal, setRefusal] = useState<EditorError | null>(null);
  const agentList = agentOptions(agents);
  const groupList = groupOptions(groups ?? [], offices);
  const isGroup = groupCheckOf(groups);
  const formRef = useRef<HTMLFormElement>(null);
  // Focus à rendre après le prochain rendu (l'élément visé n'existe parfois qu'une fois le formulaire changé).
  const pendingFocus = useRef<string | null>(null);
  useEffect(() => {
    if (pendingFocus.current === null) return;
    formRef.current?.querySelector<HTMLElement>(pendingFocus.current)?.focus();
    pendingFocus.current = null;
  }, [form]);
  const control = (stepId: string, name: string) =>
    `[data-step="${stepId}"][data-control="${name}"]`;

  const validation = validateEditor(form, isAgent, isGroup);
  const shown = refusal ?? (touched ? validation.error : null);
  const edit = (next: EditorForm) => {
    setTouched(true);
    setRefusal(null);
    setForm(next);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (validation.error || pending) return;
    setPending(true);
    const result = await onSave(form);
    // Succès : le parent ferme la fenêtre.
    if (!result.ok) {
      setRefusal(result.error);
      setPending(false);
    }
  };

  const workflowError = (name: string) =>
    shown?.scope === "workflow" && shown.field === name ? shown.message : null;
  const stepError = (stepId: string, name: string | null) =>
    shown?.scope === "step" && shown.stepId === stepId && shown.field === name
      ? shown.message
      : null;

  return (
    <SubDialog
      title={editing ? "Modifier le workflow" : "Créer un workflow"}
      onClose={onClose}
      closeBlocked={pending}
      width="56rem"
    >
      <form ref={formRef} onSubmit={submit} noValidate className="flex flex-col gap-5">
        <fieldset disabled={pending} className="m-0 flex min-w-0 flex-col gap-5 border-0 p-0">
          <p className="text-sm text-muted">
            Un workflow enchaîne des étapes confiées à vos agents. Une étape de contrôle décide de
            la suite : si c&apos;est bon, on continue ; sinon, on revient en arrière.
          </p>

          <div className="grid grid-cols-1 gap-3">
            <div>
              <label htmlFor={`${uid}-name`} className="mb-1 block text-sm font-bold">
                Nom du workflow
              </label>
              <input
                id={`${uid}-name`}
                value={form.name}
                maxLength={MAX_NAME_LENGTH}
                aria-invalid={workflowError("name") ? true : undefined}
                aria-describedby={workflowError("name") ? `${uid}-name-error` : undefined}
                onChange={(event) => edit({ ...form, name: event.target.value })}
                placeholder="Ex. : Développement relu et testé"
                className={field}
              />
              <FieldError id={`${uid}-name-error`} message={workflowError("name")} />
            </div>
            <div>
              <label htmlFor={`${uid}-description`} className="mb-1 block text-sm font-bold">
                Description <span className="font-normal text-muted">(facultative)</span>
              </label>
              <textarea
                id={`${uid}-description`}
                value={form.description}
                rows={2}
                maxLength={MAX_WORKFLOW_DESCRIPTION_LENGTH}
                aria-invalid={workflowError("description") ? true : undefined}
                aria-describedby={
                  workflowError("description") ? `${uid}-description-error` : undefined
                }
                onChange={(event) => edit({ ...form, description: event.target.value })}
                className={`${field} resize-y`}
              />
              <FieldError id={`${uid}-description-error`} message={workflowError("description")} />
            </div>
          </div>

          <section aria-labelledby={`${uid}-steps`} className="flex flex-col gap-3">
            <h3 id={`${uid}-steps`} className="text-base font-bold">
              Étapes
            </h3>
            <p className="text-sm text-muted">
              Le workflow commence par la première étape. Réordonnez avec « Monter » et « Descendre
              ».
            </p>
            <p id={`${uid}-agent-hint`} className="text-sm text-muted">
              {AGENT_OFFICE_HINT}
            </p>
            {groups === null && (
              <p className="rounded-xl bg-warning/10 px-3 py-2 text-sm text-warning">
                Groupes indisponibles : vérifiez votre connexion.
              </p>
            )}
            <FieldError id={`${uid}-steps-error`} message={workflowError("steps")} />
            <div className="flex flex-col gap-1.5">
              <h4 className="text-sm font-bold">Aperçu de l&apos;enchaînement</h4>
              <WorkflowSchema workflow={liveSchemaSource(form)} />
            </div>
            <ol className="flex flex-col gap-3">
              {form.steps.map((step, index) => {
                const sid = `${uid}-${step.id}`;
                const own = stepError(step.id, null);
                const problem = agentProblem(step, isAgent, isGroup);
                return (
                  <li
                    key={step.id}
                    aria-label={`Étape ${index + 1}`}
                    className={`flex min-w-0 flex-col gap-3 rounded-xl border p-3 ${
                      shown?.scope === "step" && shown.stepId === step.id
                        ? "border-danger bg-danger/40"
                        : "border-line bg-surface2"
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="min-w-0 flex-1 text-sm font-extrabold">
                        {stepHeading(form, index)}
                      </h4>
                      <button
                        type="button"
                        disabled={index === 0}
                        aria-label={`Monter l'étape ${index + 1}`}
                        data-step={step.id}
                        data-control="up"
                        onClick={() => {
                          pendingFocus.current = control(
                            step.id,
                            focusAfterMove(form.steps.length, index, "up").control,
                          );
                          edit(moveStep(form, index, "up"));
                        }}
                        className={smallButton}
                      >
                        Monter
                      </button>
                      <button
                        type="button"
                        disabled={index === form.steps.length - 1}
                        aria-label={`Descendre l'étape ${index + 1}`}
                        data-step={step.id}
                        data-control="down"
                        onClick={() => {
                          pendingFocus.current = control(
                            step.id,
                            focusAfterMove(form.steps.length, index, "down").control,
                          );
                          edit(moveStep(form, index, "down"));
                        }}
                        className={smallButton}
                      >
                        Descendre
                      </button>
                      <button
                        type="button"
                        disabled={!canRemoveStep(form)}
                        aria-label={`Supprimer l'étape ${index + 1}`}
                        onClick={() => {
                          const next = removeStep(form, index);
                          const target = focusAfterRemove(form.steps.length, index);
                          const neighbour =
                            target.kind === "step" ? next.steps[target.index] : undefined;
                          pendingFocus.current = neighbour
                            ? control(neighbour.id, "title")
                            : "[data-add]";
                          edit(next);
                        }}
                        className={`${smallButton} text-danger`}
                      >
                        Supprimer
                      </button>
                    </div>
                    {own && (
                      <p id={`${sid}-error`} className="text-sm font-medium text-danger">
                        {own}
                      </p>
                    )}

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label htmlFor={`${sid}-title`} className="mb-1 block text-sm font-bold">
                          Titre de l&apos;étape {index + 1}
                        </label>
                        <input
                          id={`${sid}-title`}
                          value={step.title}
                          maxLength={MAX_STEP_TITLE_LENGTH}
                          data-step={step.id}
                          data-control="title"
                          aria-invalid={own || stepError(step.id, "title") ? true : undefined}
                          aria-describedby={
                            [
                              own ? `${sid}-error` : "",
                              stepError(step.id, "title") ? `${sid}-title-error` : "",
                            ]
                              .filter(Boolean)
                              .join(" ") || undefined
                          }
                          onChange={(event) =>
                            edit(updateStep(form, index, { title: event.target.value }))
                          }
                          placeholder="Ex. : Relecture du code"
                          className={field}
                        />
                        <FieldError
                          id={`${sid}-title-error`}
                          message={stepError(step.id, "title")}
                        />
                      </div>
                      <div>
                        <label htmlFor={`${sid}-agent`} className="mb-1 block text-sm font-bold">
                          Confiée à <span className="sr-only">(étape {index + 1})</span>
                        </label>
                        <HolderSelect
                          id={`${sid}-agent`}
                          groups={groupList}
                          agents={agentList}
                          value={holderValue(step)}
                          invalid={problem !== null || stepError(step.id, "agentId") !== null}
                          describedBy={`${uid}-agent-hint${problem ? ` ${sid}-agent-problem` : ""}`}
                          title={step.title}
                          onChange={(value) => edit(setHolder(form, index, value))}
                        />
                        {problem && (
                          <p
                            id={`${sid}-agent-problem`}
                            className="mt-1 text-sm font-bold text-danger"
                          >
                            {problem}
                          </p>
                        )}
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor={`${sid}-instructions`}
                        className="mb-1 block text-sm font-bold"
                      >
                        Consignes de l&apos;étape {index + 1}
                      </label>
                      <textarea
                        id={`${sid}-instructions`}
                        value={step.instructions}
                        rows={3}
                        maxLength={MAX_STEP_INSTRUCTIONS_LENGTH}
                        aria-invalid={stepError(step.id, "instructions") ? true : undefined}
                        aria-describedby={
                          stepError(step.id, "instructions")
                            ? `${sid}-instructions-error`
                            : undefined
                        }
                        onChange={(event) =>
                          edit(updateStep(form, index, { instructions: event.target.value }))
                        }
                        placeholder="Ce que l'agent doit faire à cette étape."
                        className={`${field} resize-y`}
                      />
                      <FieldError
                        id={`${sid}-instructions-error`}
                        message={stepError(step.id, "instructions")}
                      />
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {continuationFields(step).map(({ key, label }) => {
                        const message = stepError(step.id, key);
                        return (
                          <div key={key}>
                            <label
                              htmlFor={`${sid}-${key}`}
                              className="mb-1 block text-sm font-bold"
                            >
                              {label} <span className="sr-only">(étape {index + 1})</span>
                            </label>
                            <select
                              id={`${sid}-${key}`}
                              value={continuationChoice(step, key)}
                              aria-invalid={message ? true : undefined}
                              aria-describedby={message ? `${sid}-${key}-error` : undefined}
                              onChange={(event) =>
                                edit(setContinuation(form, index, key, event.target.value))
                              }
                              className={field}
                            >
                              {continuationOptions(form, index).map((option) => (
                                <option key={option.value} value={option.value}>
                                  {option.label}
                                </option>
                              ))}
                            </select>
                            <FieldError id={`${sid}-${key}-error`} message={message} />
                          </div>
                        );
                      })}
                    </div>
                  </li>
                );
              })}
            </ol>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                data-add=""
                disabled={pending || !canAddStep(form)}
                onClick={() => edit(addStep(form, "work"))}
                className={smallButton}
              >
                Ajouter une étape de travail
              </button>
              <button
                type="button"
                disabled={pending || !canAddStep(form)}
                onClick={() => edit(addStep(form, "check"))}
                className={smallButton}
              >
                Ajouter une étape de contrôle
              </button>
            </div>
          </section>

          <div>
            <label htmlFor={`${uid}-loops`} className="mb-1 block text-sm font-bold">
              Nombre maximal de tours de correction
            </label>
            <input
              id={`${uid}-loops`}
              type="number"
              inputMode="numeric"
              min={MIN_MAX_LOOPS}
              max={MAX_MAX_LOOPS}
              value={Number.isNaN(form.maxLoops) ? "" : form.maxLoops}
              aria-invalid={workflowError("maxLoops") ? true : undefined}
              aria-describedby={`${uid}-loops-hint${workflowError("maxLoops") ? ` ${uid}-loops-error` : ""}`}
              onChange={(event) =>
                edit(
                  setMaxLoops(
                    form,
                    event.target.value === "" ? Number.NaN : Number(event.target.value),
                  ),
                )
              }
              className={`${field} sm:max-w-40`}
            />
            <p id={`${uid}-loops-hint`} className="mt-1 text-sm text-muted">
              De {MIN_MAX_LOOPS} à {MAX_MAX_LOOPS}. Passé ce nombre de retours en arrière,
              c&apos;est à vous de décider.
            </p>
            <FieldError id={`${uid}-loops-error`} message={workflowError("maxLoops")} />
          </div>
        </fieldset>

        <div className="sticky bottom-0 -mx-6 flex flex-col gap-2 border-t border-line bg-surface px-6 pt-3 pb-1 max-sm:-mx-5 max-sm:px-5">
          {/* Texte visible sans région vocale (il changerait à chaque frappe) ; seul le refus après « Enregistrer » est annoncé. */}
          <p
            id={`${uid}-summary`}
            className={`text-sm font-medium ${shown ? "text-danger" : "text-muted"}`}
          >
            {validation.error
              ? `Pour enregistrer : ${validation.error.summary}`
              : "Le workflow est cohérent : vous pouvez l'enregistrer."}
          </p>
          {refusal && (
            <p role="alert" className="text-sm font-bold text-danger">
              {refusal.summary}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" disabled={pending} onClick={onClose} className={smallButton}>
              Annuler
            </button>
            <button
              type="submit"
              disabled={validation.error !== null || pending}
              aria-describedby={`${uid}-summary`}
              className={BUTTON.primary}
            >
              {pending ? "Enregistrement…" : "Enregistrer"}
            </button>
          </div>
        </div>
      </form>
    </SubDialog>
  );
}

/** À qui confier l'étape : les groupes puis les agents, sous deux titres lus par les lecteurs d'écran. */
function HolderSelect({
  id,
  groups,
  agents,
  value,
  invalid,
  describedBy,
  title,
  onChange,
}: {
  id: string;
  groups: readonly AgentOption[];
  agents: readonly AgentOption[];
  value: string | null;
  invalid: boolean;
  describedBy: string;
  /** Titre de l'étape : indication pour choisir (la copie d'un workflow par défaut n'a pas d'agent). */
  title: string;
  onChange: (value: string) => void;
}) {
  const known = value !== null && [...groups, ...agents].some((option) => option.value === value);
  const list = (options: readonly AgentOption[]) =>
    options.map((option) => (
      <option
        key={option.value}
        value={option.value}
        disabled={option.disabled && option.value !== value}
      >
        {option.label}
      </option>
    ));
  return (
    <select
      id={id}
      value={known ? value : ""}
      aria-invalid={invalid ? true : undefined}
      aria-describedby={describedBy}
      onChange={(event) => onChange(event.target.value)}
      className={field}
    >
      {!known && (
        <option value="" disabled>
          {value !== null && !invalid
            ? "Groupe choisi (nom indisponible)"
            : title.trim()
              ? `Choisir à qui confier « ${title.trim()} »`
              : "Choisir à qui la confier"}
        </option>
      )}
      {groups.length > 0 ? (
        <>
          <optgroup label="Groupes · l'agent est choisi quand l'étape démarre">
            {list(groups)}
          </optgroup>
          <optgroup label="Agents">{list(agents)}</optgroup>
        </>
      ) : (
        list(agents)
      )}
    </select>
  );
}
