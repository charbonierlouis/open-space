"use client";

import { BUTTON } from "@/shared/ui/button";
import { FIELD } from "@/shared/ui/surface";
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { occupiedSlots } from "../domain/break-room";
import { MAX_NAME_LENGTH } from "../domain/entity";
import { freeSlots, nearestFreeSlot, type FloorSlot } from "../domain/floor-slot";
import type { Office, OfficeDraftErrors } from "../domain/office";
import { INHERIT_TOOL_ACCESS, type ToolAccess } from "../domain/tool-access";
import { AmbiancePicker } from "./ambiance-picker";
import { floorRooms } from "./break-room-view";
import { FloorPlanMap } from "./floor-plan-map";
import { accessSaveOutcome, toolsUnavailableNote } from "./company-tools-view";
import { useOrganisation } from "./organisation-provider";
import { ToolAccessField } from "./tool-access-field";
import { submittableAccess } from "./tool-access-view";
import { useCompanyTools } from "./use-company-tools";
import {
  DEFAULT_FORM,
  describeOpenFailure,
  draftFromForm,
  firstInvalidField,
  requireProject,
  refusedSlot,
  type ShownField,
  type OfficeForm,
} from "./organisation-view";
import { ProjectField, projectFieldIds } from "./project-field";
import { SizePicker } from "./size-picker";
import { SlotSelect } from "./slot-select";
import { slotChoices } from "./slot-choice-view";
import { latePreselection, preselectedSlot, selectedSlot } from "./slot-selection";
import { selectFreeSlots, selectOccupiedSlots } from "../application/organisation-session";
import type { ProjectCatalogue } from "../application/project-catalogue";

const input = FIELD;
const label = "mb-1.5 block text-sm font-bold";
const errorText = "mt-1 text-sm text-danger";

/** Donne le focus au champ en erreur : le champ lui-même, ou le choix d'un groupe de radios. */
function focusField(uid: string, field: ShownField): void {
  // Le projet : la saisie libre si elle est visible, sinon la liste.
  const element =
    document.getElementById(`${uid}-${field}`) ??
    (field === "workingDirectory" ? document.getElementById(projectFieldIds(uid).select) : null);
  if (element instanceof HTMLFieldSetElement) {
    element.querySelector<HTMLInputElement>("input:checked, input")?.focus();
  } else {
    element?.focus();
  }
}

function Legend({ children }: { children: ReactNode }) {
  return <legend className={label}>{children}</legend>;
}

/**
 * Formulaire « Construire une pièce » : nom, projet, taille, ambiance, et emplacement choisi sur le
 * plan ou dans la liste équivalente. `initialSlot` : emplacement présélectionné (« Nouvelle pièce ici »),
 * lu une seule fois à l'ouverture. Un refus `slot_taken` / `slot_not_adjacent` (la session relit la
 * liste) rafraîchit le plan et choisit l'emplacement libre le plus proche, à valider de nouveau.
 * `onBuilt` reçoit le bureau créé (la fenêtre se ferme et la caméra s'y pose) ; `onBusyChange`
 * signale qu'une construction est en cours (la fenêtre ne doit pas se fermer avant son résultat).
 */
export function BuildRoomForm({
  initialSlot = null,
  projectCatalogue = null,
  linked = false,
  onBuilt,
  onBusyChange,
}: {
  initialSlot?: FloorSlot | null;
  /** Projets de l'ordinateur proposés dans le champ « Projet » ; sans lui, saisie libre seulement. */
  projectCatalogue?: ProjectCatalogue | null;
  /** L'ordinateur est relié : la liste indisponible est redemandée quand il le devient. */
  linked?: boolean;
  onBuilt: (office: Office) => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const organisation = useOrganisation();
  const { status, offices, breakRoom, openOffice, reload } = organisation;
  const companyTools = useCompanyTools();
  const [toolAccess, setToolAccess] = useState<ToolAccess>(INHERIT_TOOL_ACCESS);
  // Bureau construit, mais ses outils n'ont pas pu être enregistrés : il a ceux de l'entreprise jusqu'à correction.
  const [built, setBuilt] = useState<{ office: Office; access: ToolAccess } | null>(null);
  const [retrying, setRetrying] = useState(false);
  const tools = companyTools.state.status === "ready" ? companyTools.state.tools : null;
  const companyToolIds = tools ? tools.map((tool) => tool.id) : [];
  const uid = useId();
  const occupied = selectOccupiedSlots(organisation);
  const free = selectFreeSlots(organisation);
  const [form, setForm] = useState<OfficeForm>(DEFAULT_FORM);
  const [fieldErrors, setFieldErrors] = useState<OfficeDraftErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  // Présélection lue une seule fois : si la cellule a été prise avant l'ouverture, la plus proche
  // libre la remplace, avec un message.
  const [preselection] = useState(() =>
    preselectedSlot({ initial: initialSlot, occupied, free, ready: status === "ready" }),
  );
  const [chosen, setChosen] = useState<FloorSlot | null>(preselection.slot);
  const [notice, setNotice] = useState<string | null>(preselection.notice);
  // Cellule refusée (prise entre-temps) : l'emplacement libre le plus proche est choisi à sa place,
  // calculé sur la liste relue par la session après le refus.
  // Présélection jugée : tout de suite si les bureaux étaient prêts à l'ouverture, sinon à leur arrivée.
  const preselectionResolved = useRef(status === "ready");
  const [refused, setRefused] = useState<FloorSlot | null>(null);
  const submitting = useRef(false);

  const nearest = refused ? nearestFreeSlot(occupied, refused) : null;
  const slot = selectedSlot({ chosen, nearest, free });
  const rooms = floorRooms(offices, breakRoom);
  const choices = slotChoices(free, rooms);

  const choose = (next: FloorSlot) => {
    setChosen(next);
    setRefused(null);
    setNotice(null);
  };

  // Bureaux arrivés après l'ouverture : la présélection est jugée alors, une seule fois.
  useEffect(() => {
    const taken = occupiedSlots(offices, breakRoom);
    const late = latePreselection({
      initial: initialSlot,
      occupied: taken,
      free: freeSlots(taken),
      ready: status === "ready",
      resolved: preselectionResolved.current,
    });
    if (late === null) return;
    preselectionResolved.current = true;
    setChosen(late.slot);
    setNotice(late.notice);
  }, [status, offices, breakRoom, initialSlot]);

  // Fenêtre fermée de force (démontage) : plus de construction à attendre.
  useEffect(() => () => onBusyChange?.(false), [onBusyChange]);
  // Réessai de l'enregistrement des outils du bureau déjà construit, avec le même accès.
  const retryAccess = async () => {
    if (!built || retrying) return;
    setRetrying(true);
    setFormError(null);
    const saved = await companyTools.api.setOfficeAccess(built.office.id, built.access);
    reload();
    const outcome = accessSaveOutcome("office", built.office.name, saved);
    if (outcome.status === "saved") {
      onBuilt(built.office);
      return;
    }
    setRetrying(false);
    setFormError(outcome.message);
  };
  const set = <K extends keyof OfficeForm>(field: K, value: OfficeForm[K]) =>
    setForm((current) => ({ ...current, [field]: value }));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (built) {
      onBuilt(built.office);
      return;
    }
    if (submitting.current) return;
    // Ce formulaire exige un projet (le domaine accepte un bureau sans projet, pour les modèles).
    const missing = requireProject(form);
    if (missing) {
      setFormError(null);
      setFieldErrors(missing);
      focusField(uid, "workingDirectory");
      return;
    }
    submitting.current = true;
    // Les refus de la tentative précédente ne valent plus : ils reviennent si le refus persiste.
    setFieldErrors({});
    setFormError(null);
    setPending(true);
    onBusyChange?.(true);
    const result = await openOffice(draftFromForm(form, slot));
    submitting.current = false;
    onBusyChange?.(false);
    if (result.ok) {
      const access = submittableAccess(toolAccess, companyToolIds);
      if (access.mode === "inherit") {
        onBuilt(result.value);
        return;
      }
      const saved = await companyTools.api.setOfficeAccess(result.value.id, access);
      reload();
      const outcome = accessSaveOutcome("office", result.value.name, saved);
      if (outcome.status === "saved") {
        onBuilt(result.value);
        return;
      }
      setBuilt({ office: result.value, access });
      setPending(false);
      setFormError(outcome.message);
      return;
    }
    setChosen(slot);
    setRefused(refusedSlot(slot, result));
    const view = describeOpenFailure(result.error);
    // Rendu tout de suite : les champs sont réactivés (fieldset) avant de recevoir le focus.
    flushSync(() => {
      setPending(false);
      setFieldErrors(view.fields);
      setFormError(view.form);
    });
    const firstInvalid = firstInvalidField(view.fields);
    if (firstInvalid) focusField(uid, firstInvalid);
  };

  const nameError = fieldErrors.name;
  const projectError = fieldErrors.workingDirectory;
  const seatsError = fieldErrors.seats;
  const ambianceError = fieldErrors.ambiance;
  const submitLabel =
    form.name.trim() === "" ? "Construire la pièce" : `Construire « ${form.name.trim()} »`;
  const noFree = status === "ready" && free.length === 0;

  return (
    <form
      onSubmit={submit}
      noValidate
      aria-label="Construire une pièce"
      className="flex flex-col gap-4 text-left"
    >
      <fieldset disabled={pending} className="flex min-w-0 flex-col gap-5 border-0 p-0">
        <div>
          <label htmlFor={`${uid}-name`} className={label}>
            Nom du bureau
          </label>
          <input
            id={`${uid}-name`}
            type="text"
            required
            autoComplete="off"
            maxLength={MAX_NAME_LENGTH}
            value={form.name}
            onChange={(e) => set("name", e.target.value)}
            aria-invalid={nameError !== undefined}
            aria-describedby={nameError ? `${uid}-name-err` : undefined}
            className={input}
          />
          <p id={`${uid}-name-err`} role="alert" className={nameError ? errorText : "sr-only"}>
            {nameError}
          </p>
        </div>
        <ProjectField
          uid={uid}
          value={form.workingDirectory}
          onChange={(value) => set("workingDirectory", value)}
          error={projectError}
          catalogue={projectCatalogue}
          linked={linked}
        />
        <fieldset
          id={`${uid}-seats`}
          aria-describedby={seatsError ? `${uid}-seats-err` : undefined}
          className="min-w-0 border-0 p-0"
        >
          <Legend>Combien de postes ?</Legend>
          <SizePicker
            name={`${uid}-seats-radio`}
            value={form.seats}
            onChange={(seats) => set("seats", seats)}
          />
          <p id={`${uid}-seats-err`} role="alert" className={seatsError ? errorText : "sr-only"}>
            {seatsError}
          </p>
        </fieldset>
        <fieldset
          id={`${uid}-ambiance`}
          aria-describedby={ambianceError ? `${uid}-ambiance-err` : undefined}
          className="min-w-0 border-0 p-0"
        >
          <Legend>Ambiance</Legend>
          <AmbiancePicker
            name={`${uid}-ambiance-radio`}
            value={form.ambiance}
            onChange={(ambiance) => set("ambiance", ambiance)}
          />
          <p
            id={`${uid}-ambiance-err`}
            role="alert"
            className={ambianceError ? errorText : "sr-only"}
          >
            {ambianceError}
          </p>
        </fieldset>
        {!tools && companyTools.state.status === "unavailable" && (
          <p role="note" className="text-sm text-muted">
            {toolsUnavailableNote("office")}
          </p>
        )}
        {tools && (
          <ToolAccessField
            level="office"
            subjectName={form.name}
            parent="company"
            companyTools={tools}
            offeredIds={companyToolIds}
            access={toolAccess}
            onChange={setToolAccess}
            disabled={built !== null}
          />
        )}
      </fieldset>

      <section aria-labelledby={`${uid}-where`} className="flex min-w-0 flex-col gap-3">
        <h3 id={`${uid}-where`} className="text-sm font-bold">
          Où construire la pièce ?
        </h3>
        {noFree ? (
          <p role="status" className="text-sm font-semibold">
            Plus aucun emplacement libre sur l&apos;étage.
          </p>
        ) : (
          <fieldset disabled={pending} className="min-w-0 border-0 p-0">
            <label htmlFor={`${uid}-slot`} className="sr-only">
              Emplacement
            </label>
            <SlotSelect id={`${uid}-slot`} choices={choices} chosen={slot} onChoose={choose} />
          </fieldset>
        )}
        {notice && (
          <p role="status" className="rounded-xl bg-surface2 px-3 py-2 text-sm font-medium">
            {notice}
          </p>
        )}
        <div className="rounded-xl border border-line bg-night p-3">
          <FloorPlanMap
            rooms={rooms}
            free={free}
            chosen={slot}
            onChoose={choose}
            disabled={pending}
          />
          <ul
            aria-label="Légende du plan"
            className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted"
          >
            <li className="flex items-center gap-1.5">
              <span aria-hidden="true" className="size-3 rounded-sm bg-[#D9B27C]" />
              Pièce existante
            </li>
            <li className="flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="size-3 rounded-sm border border-dashed border-muted"
              />
              Emplacement libre
            </li>
            <li className="flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="size-3 rounded-sm border border-surface bg-accent"
              />
              Votre choix
            </li>
            <li className="flex items-center gap-1.5">
              <span aria-hidden="true" className="h-1 w-3 rounded-full bg-warning" />
              Porte vers une voisine
            </li>
          </ul>
        </div>
      </section>

      {/* Bouton toujours visible : la barre reste collée au bas de la zone qui défile. */}
      <div className="sticky bottom-0 z-10 -mx-6 flex flex-col items-end gap-3 border-t border-line bg-surface px-6 pt-3 pb-4 max-sm:-mx-5 max-sm:items-stretch max-sm:px-5">
        {formError && (
          <p role="alert" className="text-sm font-medium text-danger">
            {formError}
          </p>
        )}
        <button
          type="submit"
          disabled={pending || (built === null && (status !== "ready" || slot === null))}
          className={`${BUTTON.primary} w-full`}
        >
          {pending ? "Construction…" : built ? "Continuer" : submitLabel}
        </button>
        {built && (
          <button
            type="button"
            onClick={() => void retryAccess()}
            disabled={retrying}
            className={`${BUTTON.discrete} w-full`}
          >
            {retrying ? "Enregistrement…" : "Réessayer d'enregistrer les outils"}
          </button>
        )}
      </div>
    </form>
  );
}
