import { DELIVERABLE_KINDS, type DeliverableKind } from "@open-space/shared/domain";
import type { DeliverableFilters } from "../application/organisation-api";
import type { TaskDeliverable } from "../domain/deliverable";
import { formatBytes } from "./deliverable-preview-view";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Âge d'un livrable en langage courant : « il y a 5 min », « hier »… */
export function relativeAge(at: number, now: number): string {
  const elapsed = Math.max(0, now - at);
  if (elapsed < MINUTE) return "à l'instant";
  if (elapsed < HOUR) return `il y a ${Math.floor(elapsed / MINUTE)} min`;
  if (elapsed < DAY) return `il y a ${Math.floor(elapsed / HOUR)} h`;
  if (elapsed < 2 * DAY) return "hier";
  if (elapsed < 30 * DAY) return `il y a ${Math.floor(elapsed / DAY)} j`;
  return "il y a plus d'un mois";
}

const KIND_LABELS: Readonly<Record<DeliverableKind, string>> = {
  html: "Page web",
  markdown: "Document",
  mermaid: "Schéma",
  image: "Image",
  csv: "Tableau",
  subtitles: "Sous-titres",
  pdf: "PDF",
  json: "JSON",
  code: "Code",
  text: "Texte",
  document: "Document Word",
  spreadsheet: "Classeur Excel",
  presentation: "Présentation",
  notebook: "Notebook",
  audio: "Audio",
  video: "Vidéo",
  other: "Fichier",
};

export const kindLabel = (kind: DeliverableKind): string => KIND_LABELS[kind];

const KIND_FILTER_LABELS: Readonly<Record<DeliverableKind, string>> = {
  html: "Pages web",
  markdown: "Documents",
  mermaid: "Schémas",
  image: "Images",
  csv: "Tableaux",
  subtitles: "Sous-titres",
  pdf: "PDF",
  json: "JSON",
  code: "Code",
  text: "Textes",
  document: "Documents Word",
  spreadsheet: "Classeurs Excel",
  presentation: "Présentations",
  notebook: "Notebooks",
  audio: "Audio",
  video: "Vidéos",
  other: "Autres fichiers",
};

/** Choix du filtre « Type » de la galerie : `value` vide = tous. */
export const KIND_FILTERS: readonly { value: DeliverableKind | ""; label: string }[] = [
  { value: "", label: "Tous les types" },
  ...DELIVERABLE_KINDS.map((kind) => ({ value: kind, label: KIND_FILTER_LABELS[kind] })),
];

export interface DeliverableCard {
  readonly id: string;
  readonly title: string;
  readonly path: string;
  readonly kind: DeliverableKind;
  readonly kindLabel: string;
  readonly sizeLabel: string;
  /** « Rose · Bureau Web · il y a 5 min » (agent et bureau omis s'ils sont inconnus). */
  readonly meta: string;
}

/** Fiche d'un livrable, lisible même sans ordinateur relié (métadonnées seulement). */
export function deliverableCard(
  deliverable: TaskDeliverable,
  context: { agentName: string | null; officeName: string | null; now: number },
): DeliverableCard {
  return {
    id: deliverable.id,
    title: deliverable.title,
    path: deliverable.path,
    kind: deliverable.kind,
    kindLabel: kindLabel(deliverable.kind),
    sizeLabel: formatBytes(deliverable.bytes),
    meta: [context.agentName, context.officeName, relativeAge(deliverable.createdAt, context.now)]
      .filter((part): part is string => part !== null)
      .join(" · "),
  };
}

export const deliverablesHeading = (count: number): string => `Livrables · ${count}`;

export interface DeliverableChip {
  readonly id: string;
  readonly label: string;
  readonly kind: DeliverableKind;
  /** Nom accessible complet du bouton. */
  readonly description: string;
}

/** Puces cliquables du résultat d'une tâche. */
export function deliverableChips(deliverables: readonly TaskDeliverable[]): DeliverableChip[] {
  return deliverables.map((d) => ({
    id: d.id,
    label: d.title,
    kind: d.kind,
    description: `Ouvrir le livrable « ${d.title} » (${kindLabel(d.kind)})`,
  }));
}

/** Formulaire de filtres de la galerie → filtres de l'API (seulement ce qui est renseigné). */
export function filtersOf(form: {
  officeId: string;
  kind: DeliverableKind | "";
  q: string;
}): DeliverableFilters {
  const q = form.q.trim();
  return {
    ...(form.officeId !== "" && { officeId: form.officeId }),
    ...(form.kind !== "" && { kind: form.kind }),
    ...(q !== "" && { q }),
  };
}

export function galleryEmptyText(filters: DeliverableFilters): string {
  const filtered =
    filters.officeId !== undefined || filters.kind !== undefined || filters.q !== undefined;
  return filtered
    ? "Aucun livrable ne correspond à ces filtres."
    : "Aucun livrable pour le moment. Les fichiers créés par vos agents apparaîtront ici.";
}

/** Page reçue ajoutée à la liste (« Voir plus »), sans doublon ; au décalage 0, elle la remplace. */
export function mergePage(
  current: readonly TaskDeliverable[],
  incoming: readonly TaskDeliverable[],
  offset: number,
): TaskDeliverable[] {
  if (offset === 0) return [...incoming];
  const known = new Set(current.map((d) => d.id));
  return [...current, ...incoming.filter((d) => !known.has(d.id))];
}
