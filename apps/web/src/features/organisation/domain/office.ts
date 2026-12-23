import {
  MAX_OFFICE_SEATS,
  MIN_OFFICE_SEATS,
  type Office as SharedOffice,
} from "@open-space/shared/domain";
import { DEFAULT_AMBIANCE, parseAmbiance, type Ambiance } from "./ambiance";
import { ensureOfficeNotCeo } from "./ceo";
import { MAX_NAME_LENGTH, type Creation, type Timestamps } from "./entity";
import { invalid, type OrganisationError } from "./errors";
import { chooseSlot, floorSlot, type FloorSlot } from "./floor-slot";
import type { OfficeGuideline } from "./office-guideline";
import { err, ok, type Result } from "./result";
import { INHERIT_TOOL_ACCESS, ensureAccessWithin, type ToolAccess } from "./tool-access";
import { normalizeOptionalWorkingDirectory } from "./working-directory";

/** Places d'un bureau : alias des bornes du shared kernel (aussi importées par `office-scene`). */
export const MIN_SEATS = MIN_OFFICE_SEATS;
export const MAX_SEATS = MAX_OFFICE_SEATS;

/**
 * Le bureau a-t-il un projet (#138) ? Un bureau « sans projet » (`workingDirectory` vide : bureau du
 * CEO, ou bureau standard dont le projet reste à choisir) n'envoie jamais de tâche au bridge.
 */
export const hasProject = (office: Pick<Office, "workingDirectory">): boolean =>
  office.workingDirectory !== "";

/** Type de bureau : le bureau du CEO (unique par entreprise, voir `ceo.ts`) ou un bureau standard. */
export type OfficeKind = "standard" | "ceo";

/**
 * Bureau : les champs du shared kernel, plus son emplacement sur l'étage et son ambiance (propres à
 * l'app web : le bridge ne les connaît pas). Deux bureaux n'occupent jamais le même emplacement.
 */
export type Office = Readonly<SharedOffice> &
  Timestamps & {
    readonly kind: OfficeKind;
    readonly slot: FloorSlot;
    readonly ambiance: Ambiance;
    /** Outils du bureau (#116) : tous ceux de l'entreprise (`inherit`) ou une sélection incluse. */
    readonly toolAccess: ToolAccess;
    /** Consignes que tous les agents du bureau suivent (#445), dans l'ordre de création. */
    readonly guidelines: readonly OfficeGuideline[];
  };

/**
 * Saisie d'un bureau. `slot` et `ambiance` sont facultatifs : sans `slot`, le bureau prend le premier
 * emplacement libre ; sans `ambiance`, le parquet clair. Ils sont validés comme le reste.
 */
export interface OfficeDraft {
  readonly name: string;
  readonly workingDirectory: string;
  readonly seats: number;
  readonly slot?: { readonly x: number; readonly y: number };
  readonly ambiance?: string;
}

/**
 * Champs modifiables d'un bureau existant. L'emplacement n'en fait pas partie : déplacer une pièce
 * est hors périmètre (#42), le type l'interdit.
 */
export type OfficeChanges = Partial<Omit<OfficeDraft, "slot">>;

type Fields = Pick<Office, "name" | "workingDirectory" | "seats"> &
  Partial<Pick<Office, "ambiance">>;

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

function validateFields(draft: OfficeChanges): Result<Partial<Fields>, OrganisationError> {
  const fields: { -readonly [K in keyof Fields]?: Fields[K] } = {};
  if (draft.name !== undefined) {
    const name = validateName(draft.name);
    if (!name.ok) return name;
    fields.name = name.value;
  }
  if (draft.workingDirectory !== undefined) {
    const directory = normalizeOptionalWorkingDirectory(draft.workingDirectory);
    if (!directory.ok) return directory;
    fields.workingDirectory = directory.value;
  }
  if (draft.seats !== undefined) {
    const seats = validateSeats(draft.seats);
    if (!seats.ok) return seats;
    fields.seats = seats.value;
  }
  if (draft.ambiance !== undefined) {
    const ambiance = parseAmbiance(draft.ambiance);
    if (!ambiance.ok) return ambiance;
    fields.ambiance = ambiance.value;
  }
  return ok(fields);
}

/** Champs d'un brouillon de bureau, tels qu'un formulaire les présente. */
export type OfficeField = keyof OfficeDraft;
/**
 * Message d'erreur par champ invalide (les champs valides sont absents). `changes` : erreur qui ne
 * porte sur aucun champ (une modification vide).
 */
export type OfficeDraftErrors = Partial<Record<OfficeField | "changes", string>>;

/**
 * Vérifie un brouillon avec les règles de l'API (nom, dossier relatif normalisé, places) et signale
 * **tous** les champs invalides, pour un formulaire. Valide, renvoie la forme normalisée.
 */
export function checkOfficeDraft(draft: OfficeDraft): Result<OfficeDraft, OfficeDraftErrors> {
  const name = validateName(draft.name);
  const workingDirectory = normalizeOptionalWorkingDirectory(draft.workingDirectory);
  const seats = validateSeats(draft.seats);
  const ambiance = draft.ambiance === undefined ? undefined : parseAmbiance(draft.ambiance);
  const slot = draft.slot === undefined ? undefined : floorSlot(draft.slot.x, draft.slot.y);
  if (name.ok && workingDirectory.ok && seats.ok && ambiance?.ok !== false && slot?.ok !== false) {
    return ok({
      name: name.value,
      workingDirectory: workingDirectory.value,
      seats: seats.value,
      ...(slot ? { slot: slot.value } : {}),
      ...(ambiance ? { ambiance: ambiance.value } : {}),
    });
  }
  const errors: { -readonly [K in OfficeField]?: string } = {};
  if (!name.ok) errors.name = name.error.message;
  if (!workingDirectory.ok) errors.workingDirectory = workingDirectory.error.message;
  if (!seats.ok) errors.seats = seats.error.message;
  if (ambiance?.ok === false) errors.ambiance = ambiance.error.message;
  if (slot?.ok === false) errors.slot = slot.error.message;
  return err(errors);
}

/**
 * Vérifie des modifications (renommer, changer d'ambiance…) comme `checkOfficeDraft` : **toutes** les
 * erreurs par champ, forme normalisée ne contenant que les champs fournis. Une modification vide est
 * refusée (rien à enregistrer).
 */
export function checkOfficeChanges(
  changes: OfficeChanges,
): Result<OfficeChanges, OfficeDraftErrors> {
  const name = changes.name === undefined ? undefined : validateName(changes.name);
  const workingDirectory =
    changes.workingDirectory === undefined
      ? undefined
      : normalizeOptionalWorkingDirectory(changes.workingDirectory);
  const seats = changes.seats === undefined ? undefined : validateSeats(changes.seats);
  const ambiance = changes.ambiance === undefined ? undefined : parseAmbiance(changes.ambiance);
  const checks = [name, workingDirectory, seats, ambiance];
  if (checks.every((check) => check === undefined)) {
    return err({ changes: "Aucune modification à enregistrer." });
  }
  if (checks.every((check) => check?.ok !== false)) {
    return ok({
      ...(name?.ok ? { name: name.value } : {}),
      ...(workingDirectory?.ok ? { workingDirectory: workingDirectory.value } : {}),
      ...(seats?.ok ? { seats: seats.value } : {}),
      ...(ambiance?.ok ? { ambiance: ambiance.value } : {}),
    });
  }
  const errors: { -readonly [K in OfficeField]?: string } = {};
  if (name?.ok === false) errors.name = name.error.message;
  if (workingDirectory?.ok === false) errors.workingDirectory = workingDirectory.error.message;
  if (seats?.ok === false) errors.seats = seats.error.message;
  if (ambiance?.ok === false) errors.ambiance = ambiance.error.message;
  return err(errors);
}

/**
 * Ouvre un bureau : nom et places sont requis, le dossier est facultatif (#138), tous validés. `occupied` : emplacements des
 * bureaux existants, lus sous le verrou de création ; l'emplacement est demandé (libre et voisin
 * d'une pièce existante) ou, à défaut, le premier emplacement libre (l'origine pour le premier
 * bureau).
 */
export function openOffice(
  { id, now }: Creation,
  draft: OfficeDraft,
  occupied: readonly FloorSlot[],
): Result<Office, OrganisationError> {
  const { slot: requested, ...rest } = draft;
  const fields = validateFields(rest);
  if (!fields.ok) return fields;
  const slot = chooseSlot(occupied, requested);
  if (!slot.ok) return slot;
  const { ambiance = DEFAULT_AMBIANCE, ...required } = fields.value;
  return ok({
    id,
    kind: "standard",
    ...(required as Omit<Fields, "ambiance">),
    slot: slot.value,
    ambiance,
    toolAccess: INHERIT_TOOL_ACCESS,
    guidelines: [],
    createdAt: now,
    updatedAt: now,
  });
}

/** Modifie les champs fournis ; la règle d'effectif (places ≥ agents) relève de `staffing`. */
export function updateOffice(
  office: Office,
  changes: OfficeChanges,
  now: number,
): Result<Office, OrganisationError> {
  const editable = ensureOfficeNotCeo(office);
  if (!editable.ok) return editable;
  const fields = validateFields(changes);
  if (!fields.ok) return err(fields.error);
  return ok({ ...office, ...fields.value, updatedAt: now });
}

/**
 * Définit l'accès aux outils du bureau (#116). Le bureau du CEO n'a aucun outil (409, avant tout) ;
 * la sélection doit être incluse dans les outils de l'entreprise (`companyToolIds`), sinon refus
 * explicite (422). La cascade vers les agents relève du cas d'usage.
 */
export function setOfficeToolAccess(
  office: Office,
  toolAccess: ToolAccess,
  companyToolIds: readonly string[],
  now: number,
): Result<Office, OrganisationError> {
  const editable = ensureOfficeNotCeo(office);
  if (!editable.ok) return editable;
  const within = ensureAccessWithin(toolAccess, companyToolIds);
  if (!within.ok) return within;
  return ok({ ...office, toolAccess: within.value, updatedAt: now });
}
