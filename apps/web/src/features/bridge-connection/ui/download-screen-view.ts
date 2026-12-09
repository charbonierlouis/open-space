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

const DOWNLOAD_PATH = "/api/desktop/download";

const href = (system: DesktopSystem) => `${DOWNLOAD_PATH}?os=${system}`;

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

const link = (system: DesktopSystem): DownloadLink => ({
  label: LINK_NAME[system],
  href: href(system),
});

const MAC_HINT: Partial<Record<DesktopSystem, string>> = {
  "mac-arm64": "Mac plus ancien, avec une puce Intel ? Choisissez « Mac (puce Intel) » ci-dessous.",
  "mac-x64": "Mac récent, avec une puce Apple ? Choisissez « Mac (puce Apple) » ci-dessous.",
};

const TITLE = "Relier mon ordinateur";

const STEPS = [
  "Téléchargez et installez l'application.",
  "Ouvrez l'application, elle vous ramène ici, relié.",
];

export function downloadScreenView(offer: DownloadOffer): DownloadScreenView {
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
          href: href(offer.primary),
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

/** État d'attente : l'application n'a pas encore répondu, ou elle a été détectée. */
export function waitingView(detected: boolean): WaitingView {
  if (!detected) return { message: "En attente de l'application…", hint: "", tone: "pending" };
  return {
    message: "Application détectée : elle vous ramène ici, relié.",
    hint: "Rien ne s'ouvre ? Cliquez sur « Ouvrir Open Space » dans la barre de menus de l'application.",
    tone: "ok",
  };
}

/** Parcours actuel (guide de connexion de l'accueil), discret : réservé aux développeurs. */
export const DEVELOPER_LINK = { label: "Je suis développeur", href: "/" } as const;
