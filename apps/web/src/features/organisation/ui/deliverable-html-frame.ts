/**
 * Cadre isolé du HTML d'un livrable (#124). Le contenu est produit par un agent : il n'est jamais
 * fiable. Il s'affiche dans une `<iframe>` dont :
 *  - le `sandbox` ne contient QUE `allow-scripts` : sans `allow-same-origin`, l'origine est opaque
 *    (ni cookies, ni stockage, ni accès à la page), et sans `allow-top-navigation`, `allow-popups`,
 *    `allow-forms`, `allow-modals`, `allow-downloads`… le contenu ne peut rien faire hors du cadre ;
 *  - le document est donné par `srcdoc` (jamais par une adresse), précédé d'une CSP qui coupe tout
 *    le réseau : `default-src 'none'` couvre `connect-src` (fetch, XHR, WebSocket, beacon), les
 *    cadres imbriqués, les médias, les objets ; seuls restent les scripts et styles en ligne et les
 *    images et polices en `data:` / `blob:`, pour que les maquettes interactives fonctionnent ;
 *  - aucun référent n'est envoyé.
 * Fonctions pures : aucune dépendance à React ni au navigateur.
 */

/** CSP du document du cadre ; sans guillemet double (elle est posée dans un attribut). */
export const HTML_FRAME_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src data: blob:",
  "font-src data:",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

/** Largeurs de prévisualisation : toute la largeur disponible, ou celle d'un téléphone. */
export const HTML_FRAME_VIEWPORTS = {
  desktop: { label: "Ordinateur", width: "100%" },
  mobile: { label: "Mobile", width: "390px" },
} as const;
export type HtmlFrameViewport = keyof typeof HTML_FRAME_VIEWPORTS;

export interface HtmlFrame {
  /** Document complet : doctype, CSP, puis le HTML de l'agent tel quel. */
  readonly srcdoc: string;
  /** Valeur de l'attribut `sandbox` : uniquement `allow-scripts`. */
  readonly sandbox: "allow-scripts";
  readonly referrerPolicy: "no-referrer";
  /** Titre accessible du cadre (lecteurs d'écran). */
  readonly title: string;
  /** Largeur CSS du cadre. */
  readonly width: string;
}

const CONTROL = /[\u0000-\u001f\u007f-\u009f]+/g;

/** Titre explicite du cadre : « Aperçu isolé de « Titre » ». */
export function frameTitle(title: string): string {
  const clean = title.replace(CONTROL, " ").trim();
  return clean === "" ? "Aperçu isolé d'un livrable HTML" : `Aperçu isolé de « ${clean} »`;
}

/**
 * Cadre isolé d'un document HTML. La CSP est la PREMIÈRE chose du document (après le doctype, pour
 * rester en mode standard) : une CSP supplémentaire injectée par l'agent ne peut que restreindre.
 */
export function htmlFrame(input: {
  html: string;
  title: string;
  viewport: HtmlFrameViewport;
}): HtmlFrame {
  return {
    srcdoc: `<!doctype html><meta http-equiv="Content-Security-Policy" content="${HTML_FRAME_CSP}">${input.html}`,
    sandbox: "allow-scripts",
    referrerPolicy: "no-referrer",
    title: frameTitle(input.title),
    width: HTML_FRAME_VIEWPORTS[input.viewport].width,
  };
}
