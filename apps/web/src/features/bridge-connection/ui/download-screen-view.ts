import type { DesktopSystem, DownloadOffer } from "../domain/desktop-download";

/** Libellés de l'écran de téléchargement : aucun mot technique, jamais de terminal (#82). */
export interface DownloadLink {
  label: string;
  href: string;
}

export interface DownloadScreenView {
  title: string;
  /** Message sans téléchargement (mobile) ; vide sinon. */
  notice: string;
  /** Bouton principal ; `null` si le système est inconnu ou mobile. */
  primary: DownloadLink | null;
  /** Précision sous le bouton principal (Mac : puce Intel ou Apple) ; vide sinon. */
  primaryHint: string;
  othersTitle: string;
  others: DownloadLink[];
  steps: string[];
}

/** Adresse de téléchargement de chaque système (fichier de configuration, jamais écrite ici). */
export type DownloadUrls = Readonly<Record<DesktopSystem, string>>;

/** Nom sur le bouton principal : « Mac » pour les deux architectures. */
const PRIMARY_NAME: Record<DesktopSystem, string> = {
  "mac-arm64": "Mac",
  "mac-x64": "Mac",
  windows: "Windows",
  linux: "Linux",
};

/** Nom dans la liste des systèmes : l'architecture Mac s'y distingue. */
const LINK_NAME: Record<DesktopSystem, string> = {
  "mac-arm64": "Mac (puce Apple)",
  "mac-x64": "Mac (puce Intel)",
  windows: "Windows",
  linux: "Linux",
};

const MAC_HINT: Partial<Record<DesktopSystem, string>> = {
  "mac-arm64": "Mac plus ancien, avec une puce Intel ? Choisissez « Mac (puce Intel) » ci-dessous.",
  "mac-x64": "Mac récent, avec une puce Apple ? Choisissez « Mac (puce Apple) » ci-dessous.",
};

const TITLE = "Relier mon ordinateur";

const STEPS = [
  "Téléchargez et installez l'application.",
  "Ouvrez l'application, elle vous ramène ici, relié.",
];

export function downloadScreenView(offer: DownloadOffer, urls: DownloadUrls): DownloadScreenView {
  const link = (system: DesktopSystem): DownloadLink => ({
    label: LINK_NAME[system],
    href: urls[system],
  });
  const base = { title: TITLE, notice: "", primary: null, primaryHint: "", steps: STEPS };
  switch (offer.kind) {
    case "mobile":
      return {
        ...base,
        notice: "Ouvrez Open Space sur votre ordinateur.",
        steps: [],
        othersTitle: "",
        others: [],
      };
    case "choose":
      return {
        ...base,
        othersTitle: "Choisissez votre système",
        others: offer.options.map(link),
      };
    case "download":
      return {
        ...base,
        primary: {
          label: `Télécharger Open Space pour ${PRIMARY_NAME[offer.primary]}`,
          href: urls[offer.primary],
        },
        primaryHint: MAC_HINT[offer.primary] ?? "",
        othersTitle: "Autres systèmes",
        others: offer.others.map(link),
      };
  }
}

export interface WaitingView {
  message: string;
  hint: string;
  tone: "pending" | "ok";
}

/** `searching` : rien ne répond ; `detected` : l'application tourne ; `linked` : un autre onglet est relié. */
export type WaitingStage = "searching" | "detected" | "linked";

/** Où se trouve « Ouvrir Open Space » : la barre de menus (Mac), la zone de notification (Windows). */
function menuLocation(system: DesktopSystem | null): string {
  if (system === "mac-arm64" || system === "mac-x64") return "la barre de menus";
  if (system === "windows") return "la zone de notification";
  return "le menu de l'application";
}

/** État d'attente de l'application, annoncé dans une région `aria-live`. */
export function waitingView(stage: WaitingStage, system: DesktopSystem | null): WaitingView {
  switch (stage) {
    case "searching":
      return { message: "En attente de l'application…", hint: "", tone: "pending" };
    case "detected":
      return {
        message: "Application détectée : Open Space s'ouvre relié dans un nouvel onglet.",
        hint: `Rien ne s'ouvre ? Cliquez sur « Ouvrir Open Space » dans ${menuLocation(system)}.`,
        tone: "ok",
      };
    case "linked":
      return {
        message: "Ordinateur relié dans l'autre onglet d'Open Space. Vous pouvez fermer celui-ci.",
        hint: "",
        tone: "ok",
      };
  }
}

/** Sonde seulement quand l'offre est connue et que l'application peut s'installer (pas sur mobile). */
export function shouldWatchForBridge(offer: DownloadOffer | null): boolean {
  return offer !== null && offer.kind !== "mobile";
}

/** Parcours actuel (guide de connexion de l'accueil), discret : réservé aux développeurs. */
export const DEVELOPER_LINK = { label: "Je suis développeur", href: "/" } as const;

/** Systèmes de la fenêtre « Reliez votre ordinateur » (#201, #377), dans l'ordre de la maquette. */
const PANEL_GROUPS: readonly { name: string; systems: readonly DesktopSystem[] }[] = [
  { name: "Windows", systems: ["windows"] },
  { name: "macOS", systems: ["mac-arm64", "mac-x64"] },
  { name: "Linux", systems: ["linux"] },
];

/** Une carte par système, avec le bouton de la dernière version de chaque architecture. */
export function desktopDownloadGroups(
  urls: DownloadUrls,
): { name: string; buttons: DownloadLink[] }[] {
  return PANEL_GROUPS.map(({ name, systems }) => ({
    name,
    buttons: systems.map((system) => ({
      label: `Télécharger pour ${LINK_NAME[system]}`,
      href: urls[system],
    })),
  }));
}
