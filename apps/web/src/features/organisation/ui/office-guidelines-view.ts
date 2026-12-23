import type { Id } from "@open-space/shared/domain";
import type { OfficeGuidelineFailure } from "../application/change-office-from-browser";
import type { Agent } from "../domain/agent";
import { isCeoOffice } from "../domain/ceo";
import type { Office } from "../domain/office";
import {
  checkOfficeGuidelineText,
  MAX_OFFICE_GUIDELINE_LENGTH,
  MAX_OFFICE_GUIDELINES,
  type OfficeGuideline,
} from "../domain/office-guideline";

/** Présentation des consignes de bureau (#445) : textes et décisions de l'écran, sans React. */

export const SAVE_FAILED_MESSAGE =
  "La consigne n'a pas été enregistrée. Votre texte est conservé : réessayez.";
/** La réponse a pu se perdre après l'enregistrement : on ne sait pas. */
export const UNCONFIRMED_SAVE_MESSAGE =
  "Enregistrement non confirmé. Votre texte est conservé : vérifiez la liste avant de réessayer.";
export const CHANGED_GUIDELINE_MESSAGE =
  "Cette consigne a été modifiée ailleurs. Enregistrer remplacera sa nouvelle version.";
export const REMOVE_FAILED_MESSAGE = "La consigne n'a pas été supprimée. Réessayez.";
export const UNSAVED_GUIDELINE_MESSAGE =
  "Votre saisie n'est pas enregistrée : enregistrez-la ou choisissez « Annuler ».";
export const ORPHANED_GUIDELINE_MESSAGE =
  "La consigne que vous modifiiez a été supprimée ailleurs. Votre texte est conservé : enregistrez-le comme nouvelle consigne, ou annulez.";
export const GUIDELINE_ADDED_MESSAGE = "Consigne ajoutée. Elle s'appliquera au prochain lancement.";
export const GUIDELINE_REVISED_MESSAGE =
  "Consigne modifiée. Le nouveau texte s'appliquera au prochain lancement.";
export const GUIDELINE_REMOVED_MESSAGE =
  "Consigne supprimée. Elle ne s'appliquera plus aux prochains lancements.";

export function vanishedOfficeMessage(name: string): string {
  return `Le bureau « ${name} » n'existe plus (fermé depuis un autre onglet). La liste est à jour.`;
}

/** Titre et sous-titre de la fenêtre pendant la vue « Consignes ». */
export function guidelinesHeading(officeName: string): { title: string; subtitle: string } {
  return { title: "Consignes", subtitle: `Bureau « ${officeName} »` };
}

/** Entrée « Consignes » de la carte d'un bureau. */
export function guidelinesButton(
  officeName: string,
  count: number,
): { label: string; accessibleName: string } {
  const suffix = count > 0 ? ` (${count})` : "";
  return { label: `Consignes${suffix}`, accessibleName: `Consignes : ${officeName}${suffix}` };
}

export function guidelinesCountLine(count: number): string {
  return count > 1
    ? `${count} / ${MAX_OFFICE_GUIDELINES} consignes, appliquées dans cet ordre`
    : `${count} / ${MAX_OFFICE_GUIDELINES} consigne, appliquée à chaque tâche`;
}

/** Compteur de la saisie : même texte compté que la validation (sans espaces de début ni de fin). */
export function guidelineCounter(draft: string): { text: string; over: boolean } {
  const length = draft.trim().length;
  return {
    text: `${length} / ${MAX_OFFICE_GUIDELINE_LENGTH} caractères`,
    over: length > MAX_OFFICE_GUIDELINE_LENGTH,
  };
}

/** Message du domaine, seulement après une tentative d'enregistrement. */
export function guidelineFormError(draft: string, attempted: boolean): string | null {
  if (!attempted) return null;
  const checked = checkOfficeGuidelineText(draft);
  return checked.ok ? null : checked.error.message;
}

/** Ce que la vue fait : lire la liste, saisir (ajout ou modification) ou confirmer une suppression. */
export type GuidelineMode =
  | { readonly kind: "list" }
  | { readonly kind: "add" }
  | { readonly kind: "edit"; readonly id: Id; readonly original: string }
  | { readonly kind: "remove"; readonly id: Id };

export function guidelineDraftDirty(mode: GuidelineMode, draft: string): boolean {
  if (mode.kind === "add") return draft.trim() !== "";
  if (mode.kind === "edit") return draft !== mode.original;
  return false;
}

/** Échap : la fenêtre (rien d'ouvert), la saisie ou la confirmation, ou rien (saisie modifiée). */
export function guidelineEscape(
  mode: GuidelineMode,
  draft: string,
): "window" | "close_form" | "keep" {
  if (mode.kind === "list") return "window";
  return guidelineDraftDirty(mode, draft) ? "keep" : "close_form";
}

/**
 * La liste a été relue. Consigne visée supprimée ailleurs : la saisie d'une modification devient un
 * ajout (`orphaned`), la confirmation d'une suppression est abandonnée. Texte changé ailleurs pendant
 * une modification : la saisie reste, et `changed` demande d'avertir (sauf si elle dit déjà pareil).
 */
export function reconcileGuidelineMode(
  mode: GuidelineMode,
  guidelines: readonly OfficeGuideline[],
  draft: string,
): { mode: GuidelineMode; orphaned: boolean; changed: boolean } {
  const unchanged = { mode, orphaned: false, changed: false };
  if (mode.kind !== "edit" && mode.kind !== "remove") return unchanged;
  const current = guidelines.find((guideline) => guideline.id === mode.id);
  if (!current) {
    return mode.kind === "edit"
      ? { mode: { kind: "add" }, orphaned: true, changed: false }
      : { mode: { kind: "list" }, orphaned: false, changed: false };
  }
  if (mode.kind === "remove" || current.text === mode.original) return unchanged;
  return {
    mode: { ...mode, original: current.text },
    orphaned: false,
    changed: current.text !== draft.trim(),
  };
}

/** La consigne qui prend la place d'une consigne supprimée (la suivante, sinon la précédente). */
export function neighborGuideline(ids: readonly Id[], removed: Id): Id | null {
  const index = ids.indexOf(removed);
  return ids[index + 1] ?? ids[index - 1] ?? null;
}

/** Refus dont le message dit quoi faire ; les autres échecs gardent le message général. */
const PRECISE_REFUSALS: readonly string[] = [
  "invalid",
  "not_found",
  "guideline_limit_reached",
  "unauthenticated",
  "rate_limited",
  "ceo_office_locked",
];

export function describeGuidelineFailure(
  failure: OfficeGuidelineFailure,
  action: "save" | "remove",
): string {
  if (failure.kind === "invalid") return failure.message;
  if (failure.kind === "rejected" && PRECISE_REFUSALS.includes(failure.code)) {
    return failure.message;
  }
  if (action === "remove") return REMOVE_FAILED_MESSAGE;
  return failure.kind === "unavailable" ? UNCONFIRMED_SAVE_MESSAGE : SAVE_FAILED_MESSAGE;
}

/** Avertissement de la fermeture d'un bureau ; `null` s'il n'a aucune consigne. */
export function guidelinesRemovalNotice(count: number): string | null {
  if (count === 0) return null;
  return count === 1
    ? "Sa consigne sera supprimée avec lui."
    : `Ses ${count} consignes seront supprimées avec lui.`;
}

/** Rappel de la fiche agent : les consignes de son bureau actuel ; rien pour le CEO. */
export function agentOfficeGuidelines(
  agent: Pick<Agent, "kind" | "officeId">,
  offices: readonly Office[],
): { title: string; guidelines: readonly OfficeGuideline[] } | null {
  const office = offices.find((known) => known.id === agent.officeId);
  if (!office || agent.kind === "ceo" || isCeoOffice(office)) return null;
  return { title: `Consignes du bureau « ${office.name} »`, guidelines: office.guidelines };
}
