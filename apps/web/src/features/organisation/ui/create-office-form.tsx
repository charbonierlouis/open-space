"use client";

import { useId, useState, type FormEvent, type InputHTMLAttributes } from "react";
import { flushSync } from "react-dom";
import { MAX_NAME_LENGTH } from "../domain/entity";
import { nearestFreeSlot, type FloorSlot } from "../domain/floor-slot";
import { MAX_SEATS, MIN_SEATS, type OfficeDraftErrors, type OfficeField } from "../domain/office";
import {
  DEFAULT_FORM,
  describeOpenFailure,
  draftFromForm,
  refusedSlot,
  slotAfterOpen,
  slotLabel,
  type OfficeForm,
} from "./organisation-view";
import { useOrganisation } from "./organisation-provider";

const input =
  "min-h-11 w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] focus-visible:ring-2 focus-visible:ring-white aria-[invalid=true]:border-red-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100";
/** Ordre des champs dans le formulaire (le focus va au premier en erreur). */
const FIELD_ORDER: readonly OfficeField[] = ["name", "workingDirectory", "seats"];
const errorText = "mt-1 text-xs text-red-700 dark:text-red-400";

/**
 * Formulaire de création d'un bureau : nom, dossier de travail, nombre de postes. `slot` : emplacement
 * présélectionné (« Nouvelle pièce ici », affiché en lecture seule) ; sans lui, premier emplacement libre.
 * Il sert une seule fois : consommé par la création, ou abandonné après un refus d'emplacement (le
 * serveur choisit alors) ; `onSlotConsumed` le signale à l'appelant, qui ne doit plus le redonner.
 */
export function CreateOfficeForm({
  slot: requested = null,
  onSlotConsumed,
}: {
  slot?: FloorSlot | null;
  onSlotConsumed?: () => void;
}) {
  const { status, offices, openOffice } = useOrganisation();
  const uid = useId();
  const [form, setForm] = useState<OfficeForm>(DEFAULT_FORM);
  const [fieldErrors, setFieldErrors] = useState<OfficeDraftErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [created, setCreated] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  // L'emplacement présélectionné sert une seule fois : une fois la pièce créée, il est pris.
  const [chosen, setSlot] = useState(requested);
  // Cellule refusée (prise entre-temps) : l'emplacement libre le plus proche est proposé à sa place,
  // calculé sur la liste relue par la session après le refus.
  const [refused, setRefused] = useState<FloorSlot | null>(null);
  const nearest = refused
    ? nearestFreeSlot(
        offices.map((office) => office.slot),
        refused,
      )
    : null;
  const slot = nearest ?? chosen;

  const set = (field: keyof OfficeForm) => (value: string) =>
    setForm((current) => ({ ...current, [field]: value }));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setPending(true);
    setCreated(null);
    const result = await openOffice(draftFromForm(form, slot));
    const remaining = slotAfterOpen(slot, result);
    if (slot && !remaining) onSlotConsumed?.();
    setSlot(remaining);
    setRefused(refusedSlot(slot, result));
    if (result.ok) {
      setPending(false);
      setFieldErrors({});
      setFormError(null);
      setCreated(result.value.name);
      setForm((current) => ({ ...DEFAULT_FORM, seats: current.seats }));
      return;
    }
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

  const field = (
    name: keyof OfficeForm,
    label: string,
    attributes: InputHTMLAttributes<HTMLInputElement>,
    help?: string,
  ) => {
    const error = fieldErrors[name];
    const describedBy = [help ? `${uid}-${name}-help` : null, error ? `${uid}-${name}-err` : null]
      .filter(Boolean)
      .join(" ");
    return (
      <div>
        <label htmlFor={`${uid}-${name}`} className="mb-1 block text-xs font-medium">
          {label}
        </label>
        <input
          {...attributes}
          id={`${uid}-${name}`}
          required
          value={form[name]}
          onChange={(e) => set(name)(e.target.value)}
          aria-invalid={error !== undefined}
          aria-describedby={describedBy || undefined}
          className={`${input} ${attributes.className ?? ""}`}
        />
        {help && (
          <p id={`${uid}-${name}-help`} className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">
            {help}
          </p>
        )}
        <p id={`${uid}-${name}-err`} role="alert" className={error ? errorText : "sr-only"}>
          {error}
        </p>
      </div>
    );
  };

  return (
    <form onSubmit={submit} noValidate aria-label="Créer un bureau">
      <fieldset disabled={pending} className="flex min-w-0 flex-col gap-3 border-0 p-0">
        {slot && (
          <p
            data-testid="create-office-slot"
            className="text-sm font-medium text-zinc-800 dark:text-zinc-200"
          >
            {slotLabel(slot, { nearest: nearest !== null })}
          </p>
        )}
        {field("name", "Nom du bureau", {
          type: "text",
          autoComplete: "off",
          maxLength: MAX_NAME_LENGTH,
        })}
        {field(
          "workingDirectory",
          "Dossier de travail",
          {
            type: "text",
            autoComplete: "off",
            spellCheck: false,
            placeholder: "mon-projet",
            className: "font-mono",
          },
          "Dossier du dépôt local, relatif à la racine des espaces de travail du bridge (ex. mon-projet ou equipe/api).",
        )}
        {field(
          "seats",
          "Nombre de postes",
          { type: "number", inputMode: "numeric", min: MIN_SEATS, max: MAX_SEATS, step: 1 },
          `Entre ${MIN_SEATS} et ${MAX_SEATS}.`,
        )}
        {formError && (
          <p role="alert" className="text-sm text-red-700 dark:text-red-400">
            {formError}
          </p>
        )}
        {created && (
          <p role="status" className="text-sm text-green-800 dark:text-green-400">
            Bureau « {created} » créé.
          </p>
        )}
        <button
          type="submit"
          disabled={pending || status !== "ready"}
          className="min-h-11 self-start rounded-md bg-[#4F46E5] px-3 py-2 text-sm font-medium text-white hover:bg-[#4338CA] focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {pending ? "Création…" : "Créer le bureau"}
        </button>
      </fieldset>
    </form>
  );
}
