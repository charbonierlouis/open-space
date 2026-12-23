import type { Id } from "@open-space/shared/domain";
import { ensureOfficeNotCeo } from "./ceo";
import { conflict, invalid, notFound, type OrganisationError } from "./errors";
import type { Office } from "./office";
import { err, ok, type Result } from "./result";

/**
 * Consigne de bureau (#445) : une règle que tous les agents du bureau suivent dans toutes leurs
 * tâches. Elle fait partie de l'agrégat `Office`, dans l'ordre de création ; ce qui est envoyé à
 * l'agent est composé par `agent-prompt.ts`.
 */
export interface OfficeGuideline {
  readonly id: Id;
  readonly text: string;
}

export const MAX_OFFICE_GUIDELINES = 20;
export const MAX_OFFICE_GUIDELINE_LENGTH = 500;
export const OFFICE_GUIDELINE_LIMIT_MESSAGE = `Limite de ${MAX_OFFICE_GUIDELINES} consignes atteinte. Supprimez-en une pour en ajouter.`;

/** Texte d'une consigne : sans espaces de début ni de fin, de 1 à 500 caractères (formulaire et API). */
export function checkOfficeGuidelineText(raw: string): Result<string, OrganisationError> {
  const text = raw.trim();
  if (text === "") {
    return invalid("text", "La consigne est vide. Écrivez une règle, puis enregistrez.");
  }
  const excess = text.length - MAX_OFFICE_GUIDELINE_LENGTH;
  if (excess > 0) {
    return invalid(
      "text",
      `La consigne dépasse ${MAX_OFFICE_GUIDELINE_LENGTH} caractères. Raccourcissez-la de ${excess} caractère${excess > 1 ? "s" : ""}.`,
    );
  }
  return ok(text);
}

const withGuidelines = (
  office: Office,
  guidelines: readonly OfficeGuideline[],
  now: number,
): Office => ({ ...office, guidelines, updatedAt: now });

/** La consigne visée existe-t-elle dans ce bureau (et le bureau en accepte-t-il) ? */
function ensureKnownGuideline(office: Office, guidelineId: Id): Result<void, OrganisationError> {
  const editable = ensureOfficeNotCeo(office);
  if (!editable.ok) return editable;
  return office.guidelines.some((guideline) => guideline.id === guidelineId)
    ? ok(undefined)
    : notFound("Consigne introuvable.");
}

/** Ajoute une consigne à la suite ; refusée au bureau du CEO et au-delà de 20. */
export function addOfficeGuideline(
  office: Office,
  { id, text }: OfficeGuideline,
  now: number,
): Result<Office, OrganisationError> {
  const editable = ensureOfficeNotCeo(office);
  if (!editable.ok) return editable;
  const checked = checkOfficeGuidelineText(text);
  if (!checked.ok) return err(checked.error);
  if (office.guidelines.length >= MAX_OFFICE_GUIDELINES) {
    return conflict("guideline_limit_reached", OFFICE_GUIDELINE_LIMIT_MESSAGE);
  }
  return ok(withGuidelines(office, [...office.guidelines, { id, text: checked.value }], now));
}

/** Remplace le texte d'une consigne, à la même place. */
export function reviseOfficeGuideline(
  office: Office,
  guidelineId: Id,
  text: string,
  now: number,
): Result<Office, OrganisationError> {
  const known = ensureKnownGuideline(office, guidelineId);
  if (!known.ok) return known;
  const checked = checkOfficeGuidelineText(text);
  if (!checked.ok) return err(checked.error);
  const revised = office.guidelines.map((guideline) =>
    guideline.id === guidelineId ? { id: guidelineId, text: checked.value } : guideline,
  );
  return ok(withGuidelines(office, revised, now));
}

export function removeOfficeGuideline(
  office: Office,
  guidelineId: Id,
  now: number,
): Result<Office, OrganisationError> {
  const known = ensureKnownGuideline(office, guidelineId);
  if (!known.ok) return known;
  const kept = office.guidelines.filter((guideline) => guideline.id !== guidelineId);
  return ok(withGuidelines(office, kept, now));
}
