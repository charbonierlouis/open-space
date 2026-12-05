import { createElement, type ReactElement } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

/**
 * Rendu Markdown assaini (#124), pour un contenu non fiable. `react-markdown` construit des
 * éléments React (jamais de HTML injecté) ; le HTML brut n'est pas interprété (il s'affiche comme du
 * texte, pas de `rehype-raw`). En plus :
 *  - seuls les liens `http(s)`, `mailto` et les ancres sont gardés (`javascript:`, `data:`… sont
 *    vidés), ouverts dans un nouvel onglet sans référent ni accès à la page ;
 *  - aucune image n'est chargée (pas de pixel espion, pas de requête réseau) : le texte alternatif
 *    la remplace.
 */

const SAFE_URL = /^(?:https?:|mailto:|#)/i;

/** Adresse conservée, sinon chaîne vide (le lien perd alors son `href`). */
export function safeUrl(url: string): string {
  const trimmed = url.trim();
  return SAFE_URL.test(trimmed) ? trimmed : "";
}

const COMPONENTS: Components = {
  a: ({ href, children }) =>
    createElement(
      "a",
      href ? { href, target: "_blank", rel: "noopener noreferrer" } : {},
      children,
    ),
  // Case d'une liste de tâches : lecture seule, mais nommée pour les lecteurs d'écran.
  input: ({ type, checked }) =>
    type === "checkbox"
      ? createElement("input", {
          type: "checkbox",
          checked: checked === true,
          disabled: true,
          readOnly: true,
          "aria-label": checked === true ? "Tâche terminée" : "Tâche à faire",
        })
      : null,
  img: ({ alt }) =>
    createElement("span", { className: "italic text-[#55546A]" }, `[image : ${alt ?? ""}]`),
};

export function markdownElement(source: string): ReactElement {
  return createElement(
    Markdown,
    { remarkPlugins: [remarkGfm], urlTransform: safeUrl, components: COMPONENTS },
    source,
  );
}
