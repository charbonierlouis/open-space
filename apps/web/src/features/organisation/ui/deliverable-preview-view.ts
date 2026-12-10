import { MAX_DELIVERABLE_READ_BYTES, type DeliverableKind } from "@open-space/shared/domain";
import type {
  DeliverableAccessError,
  DeliverableAccessReason,
} from "../application/deliverable-access";
import type { ComponentCompilation, DeliverableFile } from "../application/read-deliverable";
import { isSensitiveDeliverablePath } from "../domain/deliverable";

/** Rendu choisi selon le type du livrable ; `download` : fiche avec « Télécharger ». */
export type DeliverableRenderer =
  | "html"
  | "markdown"
  | "mermaid"
  | "image"
  | "csv"
  | "subtitles"
  | "pdf"
  | "json"
  | "code"
  | "text"
  | "docx"
  | "xlsx"
  | "notebook"
  | "audio"
  | "video"
  | "component"
  | "download";

const RENDERERS: Readonly<Record<DeliverableKind, DeliverableRenderer>> = {
  html: "html",
  markdown: "markdown",
  mermaid: "mermaid",
  image: "image",
  csv: "csv",
  subtitles: "subtitles",
  pdf: "pdf",
  json: "json",
  code: "code",
  text: "text",
  document: "docx",
  spreadsheet: "xlsx",
  // PowerPoint : la fiche suffit en version 1 (#153).
  presentation: "download",
  notebook: "notebook",
  audio: "audio",
  video: "video",
  other: "download",
};

/**
 * Rendu d'un livrable. Un code lu avec un composant compilé (`component`, présent même si la
 * compilation a échoué : le rendu montre alors le message et l'onglet Code) s'affiche en composant.
 */
export const rendererFor = (
  kind: DeliverableKind,
  file?: { readonly component?: ComponentCompilation },
): DeliverableRenderer =>
  kind === "code" && file?.component !== undefined ? "component" : RENDERERS[kind];

/** État de lecture du contenu d'un livrable. */
export type DeliverableLoad =
  | { readonly status: "idle" }
  | {
      readonly status: "loading";
      /** Avancement de la réception (0 à 1), quand l'adapter le connaît. */
      readonly progress?: number;
      /** Le bridge compile le composant React (jusqu'à 20 s) avant d'envoyer le bundle. */
      readonly compiling?: boolean;
    }
  | { readonly status: "ready"; readonly file: DeliverableFile }
  | {
      readonly status: "failed";
      readonly reason: DeliverableAccessReason;
      readonly bytes?: number;
    };

export const EMPTY_LOAD: DeliverableLoad = { status: "idle" };

/** Ce que l'aperçu affiche : un message (avec ses actions possibles), le chargement, ou le contenu. */
export type PreviewView =
  | {
      readonly type: "loading";
      readonly label: string;
      readonly progress?: number;
      /** Durée inconnue : barre sans valeur. */
      readonly indeterminate?: boolean;
    }
  | { readonly type: "content"; readonly renderer: DeliverableRenderer }
  | {
      readonly type: "message";
      readonly tone: "info" | "error";
      readonly title: string;
      readonly text: string;
      /** « Réessayer » a un sens (l'échec est passager). */
      readonly canRetry: boolean;
      /** « Voir dans le dossier » a un sens (l'ordinateur est relié et le fichier existe sans doute). */
      readonly canReveal: boolean;
    };

/** Taille lisible, virgule française : « 850 o », « 1,5 Ko », « 25 Mio ». */
export function formatBytes(bytes: number): string {
  const number = (value: number) => String(Math.round(value * 10) / 10).replace(".", ",");
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${number(bytes / 1024)} Ko`;
  return `${number(bytes / (1024 * 1024))} Mio`;
}

const LIMIT_LABEL = formatBytes(MAX_DELIVERABLE_READ_BYTES);

/**
 * Taille maximale (octets) d'un document converti dans le navigateur (Word, Excel). Choix : une borne plutôt
 * qu'un Worker. La conversion se fait sur le fil principal ; au-delà, un fichier de 20 Mio figerait
 * l'onglet (voir `deliverable-zip.ts` pour la protection contre les archives piégées).
 */
export const MAX_CONVERTED_DOCUMENT_BYTES = 10 * 1024 * 1024;
const CONVERTED_LIMIT_LABEL = formatBytes(MAX_CONVERTED_DOCUMENT_BYTES);

export const NOT_LINKED_TITLE = "Reliez votre ordinateur pour afficher ce livrable";

const message = (
  tone: "info" | "error",
  title: string,
  text: string,
  actions: { canRetry?: boolean; canReveal?: boolean } = {},
): PreviewView => ({
  type: "message",
  tone,
  title,
  text,
  canRetry: actions.canRetry ?? false,
  canReveal: actions.canReveal ?? false,
});

const notLinked = () =>
  message(
    "info",
    NOT_LINKED_TITLE,
    "Le contenu reste sur votre ordinateur : il n'est lu qu'à la demande, quand il est relié.",
  );

const sensitive = () =>
  message(
    "info",
    "Fichier sensible",
    "Ce fichier peut contenir des secrets (clés, identifiants, dépôt git) : Open Space ne l'affiche jamais.",
  );

const tooLarge = (bytes: number | undefined, linked: boolean) =>
  message(
    "info",
    "Livrable trop gros pour l'aperçu",
    bytes === undefined
      ? `Ce livrable dépasse la limite de ${LIMIT_LABEL} de l'aperçu. Ouvrez-le depuis votre dossier.`
      : `Ce livrable fait ${formatBytes(bytes)} : l'aperçu est limité à ${LIMIT_LABEL}. Ouvrez-le depuis votre dossier.`,
    { canReveal: linked },
  );

const documentTooLarge = (bytes: number, linked: boolean) =>
  message(
    "info",
    "Document trop gros pour l'aperçu",
    `Ce document fait ${formatBytes(bytes)} : l'aperçu des documents Word est limité à ${CONVERTED_LIMIT_LABEL}. Ouvrez-le depuis votre dossier.`,
    { canReveal: linked },
  );

const spreadsheetTooLarge = (bytes: number, linked: boolean) =>
  message(
    "info",
    "Classeur trop gros pour l'aperçu",
    `Ce classeur fait ${formatBytes(bytes)} : l'aperçu des classeurs Excel est limité à ${CONVERTED_LIMIT_LABEL}. Ouvrez-le depuis votre dossier.`,
    { canReveal: linked },
  );

/** Message d'un composant React qui n'a pas pu être compilé (affiché avec l'onglet Code en repli). */
export function componentFailureText(error: DeliverableAccessError): {
  title: string;
  text: string;
} {
  if (error.reason === "unsupported_import") {
    const subject =
      error.module === undefined
        ? "Une importation de ce composant n'est pas prise en charge."
        : `L'importation « ${error.module} » n'est pas prise en charge.`;
    return {
      title: "Bibliothèque non prise en charge",
      text: `${subject} Bibliothèques prises en charge : React, Tailwind, lucide-react et recharts. Le code reste visible dans l'onglet Code.`,
    };
  }
  if (error.reason === "compile_error") {
    return {
      title: "Le composant ne se compile pas",
      text: error.message ?? "Une erreur empêche de compiler ce composant.",
    };
  }
  return {
    title: "Aperçu du composant indisponible",
    text: "Ce composant n'a pas pu être préparé pour l'aperçu. Le code reste visible dans l'onglet Code.",
  };
}

function failure(
  reason: DeliverableAccessReason,
  bytes: number | undefined,
  linked: boolean,
): PreviewView {
  switch (reason) {
    case "not_linked":
      return notLinked();
    case "sensitive":
      return sensitive();
    case "too_large":
      return tooLarge(bytes, linked);
    case "not_found":
      return message(
        "error",
        "Fichier introuvable",
        "Ce fichier a été déplacé ou supprimé depuis la fin de la tâche.",
      );
    case "outside_project":
      return message(
        "error",
        "Fichier hors du projet",
        "Ce fichier n'est pas dans le dossier du projet : il n'est pas affiché.",
      );
    case "timeout":
      return message(
        "error",
        "L'ordinateur n'a pas répondu",
        "La lecture a pris trop de temps. Vérifiez que l'ordinateur est toujours relié, puis réessayez.",
        { canRetry: true, canReveal: true },
      );
    case "corrupted":
      return message(
        "error",
        "Contenu incomplet",
        "Le contenu reçu est incomplet ou abîmé. Réessayez.",
        { canRetry: true, canReveal: true },
      );
    case "superseded":
      return message(
        "error",
        "Lecture interrompue",
        "Une autre lecture a pris la place de celle-ci. Réessayez.",
        { canRetry: true, canReveal: true },
      );
    default:
      return message(
        "error",
        "Fichier illisible",
        "Ce fichier n'a pas pu être lu sur votre ordinateur.",
        { canRetry: true, canReveal: true },
      );
  }
}

/**
 * Ce que montre l'aperçu d'un livrable. Les refus connus d'avance (fichier sensible, taille connue
 * au-delà de l'aperçu) passent avant tout, ordinateur relié ou non ; sans ordinateur relié, le
 * contenu est inaccessible ; un type « autre » n'est pas lu (fiche « Télécharger »).
 */
export function previewView(input: {
  deliverable: { kind: DeliverableKind; path: string; bytes: number };
  linked: boolean;
  load: DeliverableLoad;
}): PreviewView {
  const { deliverable, linked, load } = input;
  if (isSensitiveDeliverablePath(deliverable.path)) return sensitive();
  if (deliverable.bytes > MAX_DELIVERABLE_READ_BYTES) return tooLarge(deliverable.bytes, linked);
  if (deliverable.kind === "document" && deliverable.bytes > MAX_CONVERTED_DOCUMENT_BYTES) {
    return documentTooLarge(deliverable.bytes, linked);
  }
  if (deliverable.kind === "spreadsheet" && deliverable.bytes > MAX_CONVERTED_DOCUMENT_BYTES) {
    return spreadsheetTooLarge(deliverable.bytes, linked);
  }
  if (!linked) return notLinked();
  if (load.status === "failed") return failure(load.reason, load.bytes, linked);
  if (load.status === "ready") {
    const renderer = rendererFor(deliverable.kind, load.file);
    return { type: "content", renderer };
  }
  if (rendererFor(deliverable.kind) === "download") {
    return { type: "content", renderer: "download" };
  }
  const progress = load.status === "loading" ? load.progress : undefined;
  if (load.status === "loading" && load.compiling === true) {
    return {
      type: "loading",
      label: "Compilation du composant…",
      ...(progress === undefined ? { indeterminate: true } : { progress }),
    };
  }
  return {
    type: "loading",
    label: "Chargement du livrable…",
    ...(progress !== undefined && { progress }),
  };
}

/** Message affiché quand « Voir dans le dossier » échoue. */
export function revealFailureMessage(reason: DeliverableAccessReason): string {
  switch (reason) {
    case "not_linked":
      return "Reliez votre ordinateur pour ouvrir le dossier.";
    case "reveal_unavailable":
      return "Cet ordinateur ne permet pas d'ouvrir le dossier depuis Open Space.";
    case "not_found":
      return "Ce fichier est introuvable : impossible d'ouvrir son dossier.";
    case "timeout":
      return "L'ordinateur n'a pas répondu. Réessayez.";
    default:
      return "Impossible d'ouvrir le dossier de ce livrable.";
  }
}
