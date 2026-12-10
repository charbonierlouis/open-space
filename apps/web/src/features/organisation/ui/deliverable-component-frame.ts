import { isInjectableScript } from "../domain/deliverable";
import { HTML_FRAME_CSP, frameTitle, type HtmlFrame } from "./deliverable-html-frame";

/**
 * Cadre isolé d'un composant React compilé (#153) : exactement l'isolation du HTML d'un livrable
 * (`sandbox="allow-scripts"` sans `allow-same-origin`, même CSP sans réseau, aucun référent). Le
 * `srcdoc` est le doctype, la CSP, puis un unique `<script>` qui contient le bundle : celui-ci crée
 * son conteneur et monte le composant. Le bundle vient d'un fichier non fiable compilé par le bridge ;
 * s'il pouvait fermer la balise (`</script`) ou changer l'état de l'analyseur (`<!--`), il n'est
 * jamais injecté (`null`, affiché comme un contenu corrompu).
 */
export function componentFrame(input: { bundle: string; title: string }): HtmlFrame | null {
  if (!isInjectableScript(input.bundle)) return null;
  return {
    srcdoc: `<!doctype html><meta http-equiv="Content-Security-Policy" content="${HTML_FRAME_CSP}"><script>${input.bundle}</script>`,
    sandbox: "allow-scripts",
    referrerPolicy: "no-referrer",
    title: frameTitle(input.title),
    width: "100%",
  };
}
