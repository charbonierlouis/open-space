"use client";

import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { MAX_NAME_LENGTH } from "../domain/entity";
import { nearestFreeSlot, type FloorSlot } from "../domain/floor-slot";
import type { Office, OfficeDraftErrors, OfficeField } from "../domain/office";
import { AmbiancePicker } from "./ambiance-picker";
import { FloorPlanMap } from "./floor-plan-map";
import { useOrganisation } from "./organisation-provider";
import {
  DEFAULT_FORM,
  describeOpenFailure,
  draftFromForm,
  refusedSlot,
  type OfficeForm,
} from "./organisation-view";
import { SizePicker } from "./size-picker";
import { SlotRadioGroup } from "./slot-radio-group";
import { slotChoices } from "./slot-choice-view";
import { resolveSlot } from "./slot-selection";
import { selectFreeSlots } from "../application/organisation-session";

const input =
  "min-h-11 w-full rounded-xl border border-[#D4D4DE] bg-white px-3 py-2 text-sm text-[#1C1B22] aria-[invalid=true]:border-red-600 " +
  FOCUS_RING;
const label = "mb-1.5 block text-sm font-bold";
const errorText = "mt-1 text-sm text-red-700";
/** Ordre des champs dans le formulaire (le focus va au premier en erreur). */
const FIELD_ORDER: readonly OfficeField[] = ["name", "workingDirectory"];

function Legend({ children }: { children: ReactNode }) {
  return <legend className={label}>{children}</legend>;
}

/**
 * Formulaire « Construire une pièce » : nom, projet, taille, ambiance, et emplacement choisi sur le
 * plan ou dans la liste équivalente. `initialSlot` : emplacement présélectionné (« Nouvelle pièce ici »),
 * lu une seule fois à l'ouverture. Un refus `slot_taken` / `slot_not_adjacent` (la session relit la
 * liste) rafraîchit le plan et choisit l'emplacement libre le plus proche, à valider de nouveau.
 * `onBuilt` reçoit le bureau créé (la fenêtre se ferme et la caméra s'y pose).
 */
export function BuildRoomForm({
  initialSlot = null,
  onBuilt,
}: {
  initialSlot?: FloorSlot | null;
  onBuilt: (office: Office) => void;
}) {
  const organisation = useOrganisation();
  const { status, offices, openOffice } = organisation;
  const uid = useId();
  const [form, setForm] = useState<OfficeForm>(DEFAULT_FORM);
  const [fieldErrors, setFieldErrors] = useState<OfficeDraftErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [chosen, setChosen] = useState<FloorSlot | null>(initialSlot);
  // Cellule refusée (prise entre-temps) : l'emplacement libre le plus proche est choisi à sa place,
  // calculé sur la liste relue par la session après le refus.
  const [refused, setRefused] = useState<FloorSlot | null>(null);
  const submitting = useRef(false);

  const occupied = offices.map((office) => office.slot);
  const free = selectFreeSlots(organisation);
  const nearest = refused ? nearestFreeSlot(occupied, refused) : null;
  const slot = resolveSlot(nearest ?? chosen, free);
  const rooms = offices.map((office) => ({
    slot: office.slot,
    name: office.name,
    ambiance: office.ambiance,
  }));
  const choices = slotChoices(free, rooms);

  const choose = (next: FloorSlot) => {
    setChosen(next);
    setRefused(null);
  };
  const set = <K extends keyof OfficeForm>(field: K, value: OfficeForm[K]) =>
    setForm((current) => ({ ...current, [field]: value }));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    setPending(true);
    const result = await openOffice(draftFromForm(form, slot));
    submitting.current = false;
    if (result.ok) {
      onBuilt(result.value);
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
    const firstInvalid = FIELD_ORDER.find((name) => view.fields[name] !== undefined);
    if (firstInvalid) document.getElementById(`${uid}-${firstInvalid}`)?.focus();
  };

  const nameError = fieldErrors.name;
  const projectError = fieldErrors.workingDirectory;
  const submitLabel =
    form.name.trim() === "" ? "Construire la pièce" : `Construire « ${form.name.trim()} »`;
  const noFree = status === "ready" && free.length === 0;

  return (
    <form
      onSubmit={submit}
      noValidate
      aria-label="Construire une pièce"
      className="grid gap-5 text-left lg:grid-cols-2 lg:grid-rows-[1fr_auto]"
    >
      <fieldset
        disabled={pending}
        className="flex min-w-0 flex-col gap-5 border-0 p-0 lg:col-start-1 lg:row-start-1"
      >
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
        <div>
          <label htmlFor={`${uid}-workingDirectory`} className={label}>
            Projet
          </label>
          <input
            id={`${uid}-workingDirectory`}
            type="text"
            required
            autoComplete="off"
            spellCheck={false}
            placeholder="mon-projet"
            value={form.workingDirectory}
            onChange={(e) => set("workingDirectory", e.target.value)}
            aria-invalid={projectError !== undefined}
            aria-describedby={`${uid}-workingDirectory-help${projectError ? ` ${uid}-workingDirectory-err` : ""}`}
            className={`${input} font-mono`}
          />
          <p id={`${uid}-workingDirectory-help`} className="mt-1 text-xs text-[#5B5A66]">
            Dossier du dépôt local, relatif à la racine des espaces de travail.
          </p>
          <p
            id={`${uid}-workingDirectory-err`}
            role="alert"
            className={projectError ? errorText : "sr-only"}
          >
            {projectError}
          </p>
        </div>
        <fieldset className="min-w-0 border-0 p-0">
          <Legend>Combien de postes ?</Legend>
          <SizePicker
            name={`${uid}-seats`}
            value={form.seats}
            onChange={(seats) => set("seats", seats)}
          />
        </fieldset>
        <fieldset className="min-w-0 border-0 p-0">
          <Legend>Ambiance</Legend>
          <AmbiancePicker
            name={`${uid}-ambiance`}
            value={form.ambiance}
            onChange={(ambiance) => set("ambiance", ambiance)}
          />
        </fieldset>
      </fieldset>

      <section
        aria-labelledby={`${uid}-where`}
        className="flex min-w-0 flex-col gap-3 rounded-[22px] bg-[#2E2A45] p-5 text-white lg:col-start-2 lg:row-span-2 lg:row-start-1"
      >
        <h3 id={`${uid}-where`} className="text-lg font-bold">
          Où construire la pièce ?
        </h3>
        <FloorPlanMap
          rooms={rooms}
          free={free}
          chosen={slot}
          onChoose={choose}
          disabled={pending}
        />
        <ul
          aria-label="Légende du plan"
          className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-white/85"
        >
          <li className="flex items-center gap-1.5">
            <span aria-hidden="true" className="size-3 rounded-sm bg-[#D9B27C]" />
            Pièce existante
          </li>
          <li className="flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="size-3 rounded-sm border border-dashed border-white/80"
            />
            Emplacement libre
          </li>
          <li className="flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="size-3 rounded-sm border border-white bg-[#4F46E5]"
            />
            Votre choix
          </li>
          <li className="flex items-center gap-1.5">
            <span aria-hidden="true" className="h-1 w-3 rounded-full bg-[#FACC15]" />
            Porte vers une voisine
          </li>
        </ul>
        {noFree ? (
          <p role="status" className="text-sm font-semibold">
            Plus aucun emplacement libre sur l&apos;étage.
          </p>
        ) : (
          <fieldset disabled={pending} className="min-w-0 border-0 p-0">
            <legend className="mb-1.5 text-sm font-bold">Emplacement</legend>
            <SlotRadioGroup
              name={`${uid}-slot`}
              choices={choices}
              chosen={slot}
              onChoose={choose}
            />
          </fieldset>
        )}
      </section>

      <div className="flex flex-col gap-3 lg:col-start-1 lg:row-start-2">
        {formError && (
          <p role="alert" className="text-sm font-medium text-red-700">
            {formError}
          </p>
        )}
        <button
          type="submit"
          disabled={pending || status !== "ready" || slot === null}
          className={`min-h-12 rounded-2xl bg-[#4F46E5] px-5 py-3 text-base font-bold text-white hover:bg-[#4338CA] disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`}
        >
          {pending ? "Construction…" : submitLabel}
        </button>
      </div>
    </form>
  );
}
