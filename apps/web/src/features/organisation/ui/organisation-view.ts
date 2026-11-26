import type { OpenOfficeFailure } from "../application/open-office-from-browser";
import type { FloorSlot } from "../domain/floor-slot";
import type { OfficeDraft, OfficeDraftErrors, OfficeField } from "../domain/office";
import type { Result } from "../domain/result";

/** Titre du message de repli quand l'API est indisponible. */
export const UNAVAILABLE_TITLE = "Données indisponibles";
export const UNAVAILABLE_DETAIL =
  "Les bureaux ne peuvent pas être chargés (base de données arrêtée ou API désactivée). Le bureau par défaut est affiché.";

/** Saisie du formulaire de création (tout en texte, comme les champs). */
export interface OfficeForm {
  readonly name: string;
  readonly workingDirectory: string;
  readonly seats: string;
}

export const DEFAULT_FORM: OfficeForm = { name: "", workingDirectory: "", seats: "4" };

/**
 * Brouillon du domaine depuis la saisie ; un nombre de postes vide ou illisible donnent NaN (refusé
 * par le domaine). `slot` : emplacement présélectionné (« Nouvelle pièce ici ») ; sans lui, le
 * bureau prend le premier emplacement libre.
 */
export function draftFromForm(form: OfficeForm, slot?: FloorSlot | null): OfficeDraft {
  const seats = form.seats.trim() === "" ? Number.NaN : Number(form.seats);
  return {
    name: form.name,
    workingDirectory: form.workingDirectory,
    seats,
    ...(slot ? { slot: { x: slot.x, y: slot.y } } : {}),
  };
}

/** « Emplacement : 2, -1 » : l'emplacement présélectionné, en lecture seule dans le formulaire. */
export function slotLabel(
  slot: FloorSlot,
  { nearest = false }: { nearest?: boolean } = {},
): string {
  return `Emplacement : ${slot.x}, ${slot.y}${nearest ? " (le plus proche)" : ""}`;
}

/** « 2 agents · 6 postes ». */
export function headcountLabel(agents: number, seats: number): string {
  return `${agents} agent${agents > 1 ? "s" : ""} · ${seats} poste${seats > 1 ? "s" : ""}`;
}

/** « Studio Web · 3/6 postes » : pilule du bureau ciblé. */
export function focusedOfficeSummary(name: string, agents: number, seats: number): string {
  return `${name} · ${agents}/${seats} poste${seats > 1 ? "s" : ""}`;
}

/** Dit pourquoi l'emplacement est abandonné : le formulaire propose le plus proche, à valider. */
export const SLOT_UNAVAILABLE_MESSAGE =
  "Cet emplacement n'est plus disponible. L'emplacement libre le plus proche est proposé : validez à nouveau.";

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

/**
 * Emplacement présélectionné après une tentative de création : consommé (retiré) par une création
 * réussie, et abandonné après un refus d'emplacement (pris, non voisin : le serveur choisira) ;
 * gardé après toute autre erreur (le visiteur corrige et renvoie).
 */
export function slotAfterOpen(
  slot: FloorSlot | null,
  result: Result<unknown, OpenOfficeFailure>,
): FloorSlot | null {
  if (result.ok) return null;
  return isSlotRefusal(result.error) ? null : slot;
}

const FIELDS: readonly OfficeField[] = ["name", "workingDirectory", "seats"];
const isOfficeField = (field: string | undefined): field is OfficeField =>
  FIELDS.includes(field as OfficeField);

/** Ce que le formulaire affiche après un échec : erreurs par champ et message général. */
export interface FailureView {
  readonly fields: OfficeDraftErrors;
  readonly form: string | null;
}

export function describeOpenFailure(failure: OpenOfficeFailure): FailureView {
  switch (failure.kind) {
    case "invalid":
      return { fields: failure.errors, form: null };
    case "rejected":
      if (isSlotRefusal(failure)) return { fields: {}, form: SLOT_UNAVAILABLE_MESSAGE };
      return isOfficeField(failure.field)
        ? { fields: { [failure.field]: failure.message }, form: null }
        : { fields: {}, form: failure.message };
    case "not_ready":
      return {
        fields: {},
        form: `${UNAVAILABLE_TITLE} : réessayez quand la liste est chargée.`,
      };
    case "unavailable":
      return {
        fields: {},
        form: `${UNAVAILABLE_TITLE} : le bureau n'a pas pu être créé, ou le serveur n'a pas répondu à temps (il a peut-être été créé : la liste a été relue).`,
      };
  }
}
