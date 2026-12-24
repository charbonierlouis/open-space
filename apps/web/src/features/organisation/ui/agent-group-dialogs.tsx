"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { BUTTON } from "@/shared/ui/button";
import { SubDialog } from "@/shared/ui/sub-dialog";
import { CARD, CHOICE, CHOICE_INPUT, FIELD } from "@/shared/ui/surface";
import type { Id } from "@open-space/shared/domain";
import type { AgentGroup } from "../domain/agent-group";
import {
  deletionView,
  describeGroupFailure,
  groupOffices,
  memberChoices,
  ORDER_HINT,
  toggleMember,
  type GroupFailureView,
} from "./agent-groups-view";
import { useOrganisation } from "./organisation-provider";

const actions = "flex flex-wrap justify-end gap-2 max-sm:*:flex-1";

function Alert({ children }: { children: string }) {
  return (
    <p role="alert" className="text-sm font-medium text-danger">
      <span aria-hidden="true">⚠ </span>
      {children}
    </p>
  );
}

/**
 * « Nouveau groupe » ou « Modifier « X » » (#414) : nom, bureau (à la création seulement) et membres.
 * Le rang affiché est celui que le serveur retiendra. Une saisie refusée est gardée.
 */
export function AgentGroupForm({
  group,
  initialOfficeId,
  onClose,
  onSaved,
}: {
  /** `null` : création. */
  group: AgentGroup | null;
  initialOfficeId: Id | null;
  onClose: () => void;
  onSaved: (group: AgentGroup) => void;
}) {
  const uid = useId();
  const { offices, agentsByOffice, createAgentGroup, updateAgentGroup } = useOrganisation();
  const choices = groupOffices(offices);
  const [name, setName] = useState(group?.name ?? "");
  const [officeId, setOfficeId] = useState<Id | null>(
    group?.officeId ?? initialOfficeId ?? choices[0]?.id ?? null,
  );
  const [chosen, setChosen] = useState<readonly Id[]>(group?.memberIds ?? []);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<GroupFailureView | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const members = memberChoices(
    officeId === null ? [] : (agentsByOffice[officeId] ?? []),
    group?.memberIds ?? [],
    chosen,
  );
  // Un agent parti entre-temps n'est plus proposé : il ne doit pas non plus être envoyé.
  const kept = chosen.filter((id) => members.some((member) => member.id === id));
  const nameError = failure?.field === "name" ? failure.message : null;

  useEffect(() => {
    if (failure?.field === "name") field.current?.focus();
  }, [failure]);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (pending || officeId === null) return;
    setPending(true);
    setFailure(null);
    const draft = { name, memberIds: kept };
    const result = group
      ? await updateAgentGroup(group.id, draft)
      : await createAgentGroup(officeId, draft);
    setPending(false);
    if (result.ok) onSaved(result.value);
    else setFailure(describeGroupFailure(result.error));
  };

  return (
    <SubDialog
      title={group ? `Modifier « ${group.name} »` : "Nouveau groupe"}
      onClose={onClose}
      closeBlocked={pending}
      width="40rem"
    >
      <form onSubmit={(event) => void save(event)} noValidate className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${uid}-name`} className="text-sm font-medium text-muted">
            Nom du groupe
          </label>
          <input
            ref={field}
            id={`${uid}-name`}
            value={name}
            readOnly={pending}
            autoComplete="off"
            placeholder="Ex. : Développeurs"
            onChange={(event) => {
              setName(event.target.value);
              setFailure(null);
            }}
            aria-invalid={nameError ? true : undefined}
            aria-describedby={nameError ? `${uid}-name-error` : undefined}
            className={FIELD}
          />
          <div id={`${uid}-name-error`}>{nameError && <Alert>{nameError}</Alert>}</div>
        </div>

        {group ? (
          <p className="text-sm text-muted">
            Bureau « {offices.find((office) => office.id === group.officeId)?.name ?? "fermé"} »
          </p>
        ) : (
          <fieldset disabled={pending} className="min-w-0 border-0 p-0">
            <legend className="mb-2 text-sm font-medium text-muted">Bureau</legend>
            <div className="flex flex-wrap gap-2">
              {choices.map((office) => (
                <label key={office.id} className={`${CHOICE} max-w-full`}>
                  <input
                    type="radio"
                    name={`${uid}-office`}
                    checked={office.id === officeId}
                    onChange={() => {
                      setOfficeId(office.id);
                      setChosen([]);
                      setFailure(null);
                    }}
                    className={CHOICE_INPUT}
                  />
                  <span className="min-w-0 break-words">{office.name}</span>
                </label>
              ))}
            </div>
          </fieldset>
        )}

        <fieldset
          disabled={pending}
          aria-describedby={`${uid}-order`}
          className="min-w-0 border-0 p-0"
        >
          <legend className="mb-2 text-sm font-medium text-muted">
            Membres · {kept.length} {kept.length > 1 ? "choisis" : "choisi"}
          </legend>
          {members.length === 0 ? (
            <p className="text-sm text-muted">
              Aucun agent dans ce bureau. Vous pouvez créer le groupe vide et l&apos;équiper plus
              tard.
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              {members.map((member) => (
                <label
                  key={member.id}
                  className="flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border border-line bg-surface2 px-3 py-2 has-checked:border-accent has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus"
                >
                  <input
                    type="checkbox"
                    checked={member.checked}
                    onChange={() => setChosen(toggleMember(chosen, member.id))}
                    className="size-6 shrink-0 accent-accent focus-visible:outline-none"
                  />
                  <span className="min-w-0 text-sm">
                    <span className="block font-medium break-words">{member.name}</span>
                    <span className="block break-words text-muted">{member.detail}</span>
                  </span>
                </label>
              ))}
            </div>
          )}
          <p id={`${uid}-order`} className="mt-2 text-sm text-muted">
            {ORDER_HINT}
          </p>
        </fieldset>

        {failure && failure.field === null && <Alert>{failure.message}</Alert>}
        <div className={actions}>
          <button type="button" onClick={onClose} disabled={pending} className={BUTTON.secondary}>
            Annuler
          </button>
          <button type="submit" aria-disabled={pending} className={BUTTON.primary}>
            {pending ? "Enregistrement…" : group ? "Enregistrer" : "Créer le groupe"}
          </button>
        </div>
      </form>
    </SubDialog>
  );
}

/** Suppression d'un groupe : confirmée, ou refusée en montrant les tâches qui en dépendent. */
export function AgentGroupDeletion({
  group,
  onClose,
  onDeleted,
  onOpenTask,
}: {
  group: AgentGroup;
  onClose: () => void;
  onDeleted: () => void;
  onOpenTask?: (taskId: Id) => void;
}) {
  const { tasks, agentsByOffice, deleteAgentGroup } = useOrganisation();
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const view = deletionView(group, tasks, agentsByOffice[group.officeId] ?? []);
  const first = view.tasks[0];

  const confirm = async () => {
    if (pending) return;
    setPending(true);
    setFailure(null);
    const result = await deleteAgentGroup(group.id);
    setPending(false);
    if (result.ok) onDeleted();
    else setFailure(describeGroupFailure(result.error).message);
  };

  return (
    <SubDialog
      title={view.title}
      onClose={onClose}
      closeBlocked={pending}
      initialFocus="[data-autofocus]"
      width="32.5rem"
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm">{view.body}</p>
        {view.tasks.length > 0 && (
          <ul className="flex flex-col gap-2">
            {view.tasks.map((task) => (
              <li key={task.id} className={`${CARD} flex flex-col gap-1 text-sm`}>
                <span className="font-medium wrap-anywhere">{task.title}</span>
                <span className="font-medium text-warning">{task.state}</span>
              </li>
            ))}
          </ul>
        )}
        {failure && <Alert>{failure}</Alert>}
        <div className={actions}>
          <button
            type="button"
            data-autofocus=""
            aria-disabled={pending}
            onClick={() => {
              if (!pending) onClose();
            }}
            className={BUTTON.secondary}
          >
            {view.allowed ? "Garder le groupe" : "Fermer"}
          </button>
          {view.allowed ? (
            <button
              type="button"
              aria-disabled={pending}
              onClick={() => void confirm()}
              className={BUTTON.danger}
            >
              {pending ? "Suppression…" : "Supprimer le groupe"}
            </button>
          ) : (
            first &&
            onOpenTask && (
              <button type="button" onClick={() => onOpenTask(first.id)} className={BUTTON.primary}>
                Voir la tâche
              </button>
            )
          )}
        </div>
      </div>
    </SubDialog>
  );
}
