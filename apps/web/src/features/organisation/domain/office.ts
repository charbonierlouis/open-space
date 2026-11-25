import {
  MAX_OFFICE_SEATS,
  MIN_OFFICE_SEATS,
  type Office as SharedOffice,
} from "@open-space/shared/domain";
import { MAX_NAME_LENGTH, type Creation, type Timestamps } from "./entity";
import { invalid, type OrganisationError } from "./errors";
import { err, ok, type Result } from "./result";
import { normalizeWorkingDirectory } from "./working-directory";

/** Places d'un bureau : alias des bornes du shared kernel (aussi importées par `office-scene`). */
export const MIN_SEATS = MIN_OFFICE_SEATS;
export const MAX_SEATS = MAX_OFFICE_SEATS;

export type Office = Readonly<SharedOffice> & Timestamps;

export interface OfficeDraft {
  readonly name: string;
  readonly workingDirectory: string;
  readonly seats: number;
}

type Fields = Pick<Office, "name" | "workingDirectory" | "seats">;

function validateName(raw: string): Result<string, OrganisationError> {
  const name = raw.trim();
  if (name.length < 1 || name.length > MAX_NAME_LENGTH) {
    return invalid("name", `Le nom doit contenir de 1 à ${MAX_NAME_LENGTH} caractères.`);
  }
  return ok(name);
}

function validateSeats(seats: number): Result<number, OrganisationError> {
  if (!Number.isInteger(seats) || seats < MIN_SEATS || seats > MAX_SEATS) {
    return invalid(
      "seats",
      `Le nombre de postes doit être un entier de ${MIN_SEATS} à ${MAX_SEATS}.`,
    );
  }
  return ok(seats);
}

function validateFields(draft: Partial<OfficeDraft>): Result<Partial<Fields>, OrganisationError> {
  const fields: { -readonly [K in keyof Fields]?: Fields[K] } = {};
  if (draft.name !== undefined) {
    const name = validateName(draft.name);
    if (!name.ok) return name;
    fields.name = name.value;
  }
  if (draft.workingDirectory !== undefined) {
    const directory = normalizeWorkingDirectory(draft.workingDirectory);
    if (!directory.ok) return directory;
    fields.workingDirectory = directory.value;
  }
  if (draft.seats !== undefined) {
    const seats = validateSeats(draft.seats);
    if (!seats.ok) return seats;
    fields.seats = seats.value;
  }
  return ok(fields);
}

/** Champs d'un brouillon de bureau, tels qu'un formulaire les présente. */
export type OfficeField = keyof OfficeDraft;
/** Message d'erreur par champ invalide (les champs valides sont absents). */
export type OfficeDraftErrors = Partial<Record<OfficeField, string>>;

/**
 * Vérifie un brouillon avec les règles de l'API (nom, dossier relatif normalisé, places) et signale
 * **tous** les champs invalides, pour un formulaire. Valide, renvoie la forme normalisée.
 */
export function checkOfficeDraft(draft: OfficeDraft): Result<OfficeDraft, OfficeDraftErrors> {
  const name = validateName(draft.name);
  const workingDirectory = normalizeWorkingDirectory(draft.workingDirectory);
  const seats = validateSeats(draft.seats);
  if (name.ok && workingDirectory.ok && seats.ok) {
    return ok({ name: name.value, workingDirectory: workingDirectory.value, seats: seats.value });
  }
  const errors: { -readonly [K in OfficeField]?: string } = {};
  if (!name.ok) errors.name = name.error.message;
  if (!workingDirectory.ok) errors.workingDirectory = workingDirectory.error.message;
  if (!seats.ok) errors.seats = seats.error.message;
  return err(errors);
}

/** Ouvre un bureau : tous les champs sont requis et validés. */
export function openOffice(
  { id, now }: Creation,
  draft: OfficeDraft,
): Result<Office, OrganisationError> {
  const fields = validateFields(draft);
  if (!fields.ok) return fields;
  return ok({ id, ...(fields.value as Fields), createdAt: now, updatedAt: now });
}

/** Modifie les champs fournis ; la règle d'effectif (places ≥ agents) relève de `staffing`. */
export function updateOffice(
  office: Office,
  changes: Partial<OfficeDraft>,
  now: number,
): Result<Office, OrganisationError> {
  const fields = validateFields(changes);
  if (!fields.ok) return err(fields.error);
  return ok({ ...office, ...fields.value, updatedAt: now });
}
