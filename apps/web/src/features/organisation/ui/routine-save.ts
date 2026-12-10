import type { CompanyApiFailure } from "../application/company-api";
import type { RoutineApi, RoutineListing } from "../application/routine-api";
import { err, ok, type Result } from "../domain/result";
import {
  checkRoutineForm,
  isFormField,
  routineChanges,
  type RoutineFormContext,
  type RoutineFormErrors,
  type RoutineFormValues,
} from "./routine-form-view";

/** Les erreurs placées sur les champs, et la phrase qui les résume (annoncée en haut du formulaire). */
export interface RoutineSaveError {
  readonly fields: RoutineFormErrors;
  readonly summary: string;
}

/** Message d'un échec de l'API pour une action sur une routine (pause, suppression, essai…). */
export function routineFailureMessage(failure: CompanyApiFailure): string {
  switch (failure.kind) {
    case "rejected":
      return failure.message;
    case "unauthenticated":
      return "Votre session a expiré : reconnectez-vous.";
    case "unavailable":
      return "Le service ne répond pas. Réessayez dans un instant.";
  }
}

const firstMessage = (fields: RoutineFormErrors): string =>
  Object.values(fields).find((message) => message !== undefined) ?? "Vérifiez le formulaire.";

/**
 * Enregistre la routine du formulaire : validée d'abord par le domaine (une routine incohérente ne
 * part pas), puis créée, ou modifiée avec les seuls champs changés. Un refus du serveur (422 avec son
 * champ) est replacé sur le champ du formulaire.
 */
export async function saveRoutine({
  api,
  values,
  context,
}: {
  api: RoutineApi;
  values: RoutineFormValues;
  context: RoutineFormContext;
}): Promise<Result<RoutineListing | null, RoutineSaveError>> {
  const checked = checkRoutineForm(values, context);
  if (!checked.ok) return err({ fields: checked.error, summary: firstMessage(checked.error) });
  const { existing } = context;
  const { request } = checked.value;
  if (existing === null) return fromApi(await api.create(request));
  const changes = routineChanges(existing, request);
  // Rien n'a changé : pas d'appel, la routine reste telle quelle.
  if (Object.keys(changes).length === 0) return ok(null);
  return fromApi(await api.update(existing.id, changes));
}

function fromApi(
  sent: Result<RoutineListing, CompanyApiFailure>,
): Result<RoutineListing, RoutineSaveError> {
  if (sent.ok) return sent;
  const { error } = sent;
  if (error.kind === "rejected") {
    // Un champ que le formulaire ne montre pas devient un message général.
    const fields = isFormField(error.field) ? { [error.field]: error.message } : {};
    return err({ fields, summary: error.message });
  }
  const summary =
    error.kind === "unauthenticated"
      ? "Votre session a expiré : reconnectez-vous pour enregistrer."
      : "La routine n'a pas pu être enregistrée. Vérifiez la connexion et réessayez.";
  return err({ fields: {}, summary });
}
