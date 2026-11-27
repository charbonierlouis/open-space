import type { ProjectListing } from "../application/project-catalogue";

/** État de la liste des projets pour le formulaire : en cours de chargement, reçue ou indisponible. */
export type ProjectListState =
  | { readonly status: "loading" }
  | { readonly status: "listed"; readonly names: readonly string[]; readonly truncated: boolean }
  | { readonly status: "unavailable" };

export const PROJECT_TEXT = {
  label: "Projet",
  placeholder: "Choisir un projet…",
  other: "Autre…",
  refresh: "Actualiser",
  loading: "Recherche des projets de votre ordinateur…",
  empty:
    "Aucun projet trouvé dans le dossier des espaces de travail de votre ordinateur (par défaut ~/OpenSpace). Créez-y un dossier, puis Actualiser.",
  unavailable: "Ordinateur non relié : tapez le nom du dossier.",
  freeLabel: "Nom du dossier",
  freeHelp: "Dossier du dépôt local, relatif à la racine des espaces de travail.",
} as const;

/** Valeurs d'option : l'invite et « Autre… » ; les projets sont désignés par leur index (aucune collision possible). */
const PLACEHOLDER_VALUE = "";
const OTHER_VALUE = "other";

export interface ProjectChoiceView {
  /** Liste déroulante (invite, projets, « Autre… ») ; `null` quand il n'y a rien à choisir. */
  readonly select: {
    readonly options: readonly { value: string; label: string }[];
    readonly value: string;
  } | null;
  /** Le champ de saisie libre est visible. */
  readonly showInput: boolean;
  readonly message: { text: string; tone: "info" | "warning" } | null;
  readonly loading: boolean;
  readonly canRefresh: boolean;
}

/** Réponse du port (ou absence de réponse : chargement) → état de la liste. */
export function projectListState(listing: ProjectListing | null): ProjectListState {
  if (listing === null) return { status: "loading" };
  return listing.status === "listed"
    ? { status: "listed", names: listing.names, truncated: listing.truncated }
    : { status: "unavailable" };
}

/**
 * Ce que le champ « Projet » montre. `value` : le dossier saisi ou choisi ; `other` : « Autre… » a été
 * choisi (la saisie libre est ouverte). Le repli sur la saisie libre est toujours possible : liste
 * absente, vide, ou projet qui n'y figure pas.
 */
export function projectChoiceView(
  list: ProjectListState,
  value: string,
  other: boolean,
): ProjectChoiceView {
  switch (list.status) {
    case "loading":
      return {
        select: null,
        showInput: true,
        message: { text: PROJECT_TEXT.loading, tone: "info" },
        loading: true,
        canRefresh: false,
      };
    case "unavailable":
      return {
        select: null,
        showInput: true,
        message: { text: PROJECT_TEXT.unavailable, tone: "warning" },
        loading: false,
        canRefresh: true,
      };
    case "listed": {
      if (list.names.length === 0) {
        return {
          select: null,
          showInput: true,
          message: { text: PROJECT_TEXT.empty, tone: "info" },
          loading: false,
          canRefresh: true,
        };
      }
      const index = list.names.indexOf(value);
      const selected = other
        ? OTHER_VALUE
        : index >= 0
          ? String(index)
          : value === ""
            ? PLACEHOLDER_VALUE
            : OTHER_VALUE;
      return {
        select: {
          options: [
            { value: PLACEHOLDER_VALUE, label: PROJECT_TEXT.placeholder },
            ...list.names.map((name, i) => ({ value: String(i), label: name })),
            { value: OTHER_VALUE, label: PROJECT_TEXT.other },
          ],
          value: selected,
        },
        showInput: selected === OTHER_VALUE,
        message: list.truncated
          ? {
              text: `Seuls les ${list.names.length} premiers projets sont listés : choisissez « ${PROJECT_TEXT.other} » pour taper un autre nom.`,
              tone: "info",
            }
          : null,
        loading: false,
        canRefresh: true,
      };
    }
  }
}

/**
 * Effet d'un choix dans la liste : le dossier à retenir (`null` : inchangé) et l'état de la saisie
 * libre. Une valeur inconnue revient à l'invite.
 */
export function chooseProject(
  optionValue: string,
  names: readonly string[],
): { workingDirectory: string | null; other: boolean } {
  if (optionValue === OTHER_VALUE) return { workingDirectory: null, other: true };
  const name = /^\d+$/.test(optionValue) ? names[Number(optionValue)] : undefined;
  return { workingDirectory: name ?? "", other: false };
}

/**
 * « Autre… » après un changement de la valeur du formulaire. `known` : la dernière valeur que le
 * champ a lui-même émise ou constatée. Une valeur différente est un changement venu de l'extérieur ;
 * remise à zéro (vide), elle referme « Autre… ». Un champ vidé à la saisie reste ouvert.
 */
export function reconcileOther(input: { other: boolean; known: string; value: string }): {
  other: boolean;
  known: string;
} {
  const { other, known, value } = input;
  if (value === known) return { other, known };
  return { other: value === "" ? false : other, known: value };
}

/** La liste est redemandée à chaque retour de la liaison (l'ordinateur a pu changer), quel que soit son état. */
export function shouldRefreshOnLink(
  wasLinked: boolean,
  linked: boolean,
  _list: ProjectListState,
): boolean {
  return !wasLinked && linked;
}

/** Liaison perdue : la liste reçue est périmée, elle est marquée « indisponible ». */
export function shouldMarkUnavailableOnUnlink(
  wasLinked: boolean,
  linked: boolean,
  list: ProjectListState,
): boolean {
  return wasLinked && !linked && list.status === "listed";
}
