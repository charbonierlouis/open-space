import { DEFAULT_AMBIANCE, type Ambiance } from "../domain/ambiance";
import type { OpenOfficeFailure } from "../application/open-office-from-browser";
import type { FloorSlot } from "../domain/floor-slot";
import type { OfficeDraft, OfficeDraftErrors } from "../domain/office";
import type { Result } from "../domain/result";
import { NOT_READY_MESSAGE, officeErrorMessage } from "./office-errors-view";

/** Titre du message de repli quand l'API est indisponible. */
export const UNAVAILABLE_TITLE = "Données indisponibles";
export const UNAVAILABLE_DETAIL =
  "Les bureaux ne peuvent pas être chargés (base de données arrêtée ou API désactivée). Le bureau par défaut est affiché.";

/** Saisie du formulaire « Construire une pièce » (l'emplacement est choisi à part, sur le plan). */
export interface OfficeForm {
  readonly name: string;
  /** Le projet : dossier du dépôt, relatif à la racine des espaces de travail. */
  readonly workingDirectory: string;
  readonly seats: number;
  readonly ambiance: Ambiance;
}

export const DEFAULT_FORM: OfficeForm = {
  name: "",
  workingDirectory: "",
  seats: 4,
  ambiance: DEFAULT_AMBIANCE,
};

/**
 * Brouillon du domaine depuis la saisie. `slot` : emplacement choisi sur le plan ; sans lui, le
 * bureau prend le premier emplacement libre.
 */
export function draftFromForm(form: OfficeForm, slot?: FloorSlot | null): OfficeDraft {
  return {
    name: form.name,
    workingDirectory: form.workingDirectory,
    seats: form.seats,
    ambiance: form.ambiance,
    ...(slot ? { slot: { x: slot.x, y: slot.y } } : {}),
  };
}

/** « Studio Web · 3/6 postes » : pilule du bureau ciblé. */
export function focusedOfficeSummary(name: string, agents: number, seats: number): string {
  return `${name} · ${agents}/${seats} poste${seats > 1 ? "s" : ""}`;
}

const SLOT_REFUSALS: readonly string[] = ["slot_taken", "slot_not_adjacent"];
const isSlotRefusal = (failure: OpenOfficeFailure): boolean =>
  failure.kind === "rejected" && SLOT_REFUSALS.includes(failure.code);

/** L'emplacement refusé (pris, non voisin) par ce résultat, sinon `null`. */
export function refusedSlot(
  slot: FloorSlot | null,
  result: Result<unknown, OpenOfficeFailure>,
): FloorSlot | null {
  return !result.ok && isSlotRefusal(result.error) ? slot : null;
}

/** Champs que le formulaire affiche, dans l'ordre : le focus va au premier en erreur. */
export const FIELD_ORDER = ["name", "workingDirectory", "seats", "ambiance"] as const;
export type ShownField = (typeof FIELD_ORDER)[number];
const isShownField = (field: string | undefined): field is ShownField =>
  FIELD_ORDER.includes(field as ShownField);

/** Premier champ affiché en erreur (focus après un refus), `null` s'il n'y en a pas. */
export function firstInvalidField(errors: OfficeDraftErrors): ShownField | null {
  return FIELD_ORDER.find((field) => errors[field] !== undefined) ?? null;
}

/**
 * Erreurs de validation réparties entre les champs affichés et le message général : une erreur sans
 * zone dédiée (emplacement, modification vide) ne doit jamais rester muette.
 */
function splitErrors(errors: OfficeDraftErrors): FailureView {
  const fields: { -readonly [K in ShownField]?: string } = {};
  const general: string[] = [];
  for (const [field, message] of Object.entries(errors)) {
    if (isShownField(field)) fields[field] = message;
    else general.push(message);
  }
  return { fields, form: general.length > 0 ? general.join(" ") : null };
}

/** Ce que le formulaire affiche après un échec : erreurs par champ et message général. */
export interface FailureView {
  readonly fields: OfficeDraftErrors;
  readonly form: string | null;
}

export function describeOpenFailure(failure: OpenOfficeFailure): FailureView {
  switch (failure.kind) {
    case "invalid":
      return splitErrors(failure.errors);
    case "rejected":
      if (isSlotRefusal(failure)) {
        return { fields: {}, form: officeErrorMessage(failure.code, failure.message) };
      }
      return isShownField(failure.field)
        ? { fields: { [failure.field]: failure.message }, form: null }
        : { fields: {}, form: officeErrorMessage(failure.code, failure.message) };
    case "not_ready":
      return {
        fields: {},
        form: NOT_READY_MESSAGE,
      };
    case "unavailable":
      return {
        fields: {},
        form: `${UNAVAILABLE_TITLE} : le bureau n'a pas pu être créé, ou le serveur n'a pas répondu à temps (il a peut-être été créé : la liste a été relue).`,
      };
  }
}

/**
 * « Construire une pièce » exige un projet (#138) : le domaine accepte un bureau sans projet (modèles),
 * mais ce formulaire garde son comportement. `null` : le projet est renseigné.
 */
export function requireProject(form: OfficeForm): OfficeDraftErrors | null {
  return form.workingDirectory.trim() === "" ? { workingDirectory: "Choisissez un projet." } : null;
}
