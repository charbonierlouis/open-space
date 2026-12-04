import { toBase64 } from "./deliverable-media";

/**
 * Schéma Mermaid d'un livrable (#124). La bibliothèque est chargée à la demande (import dynamique :
 * elle est lourde) et configurée en `securityLevel: "strict"` (pas de clic, HTML des étiquettes
 * assaini). Le SVG obtenu n'est JAMAIS inséré dans la page : il est affiché par `<img>` (data URL),
 * où aucun script ne s'exécute, comme n'importe quel SVG de livrable.
 */
export const MERMAID_CONFIG = {
  startOnLoad: false,
  securityLevel: "strict",
  // Étiquettes en SVG pur (pas de `foreignObject`) : elles s'affichent aussi dans une <img>.
  flowchart: { htmlLabels: false },
  theme: "neutral",
} as const;

/** Source au-delà de laquelle Mermaid n'est pas sollicité (blocage de l'onglet). */
export const MAX_MERMAID_SOURCE_LENGTH = 50_000;

/** Ce que l'on utilise de Mermaid (l'API réelle est plus large). */
export interface MermaidApi {
  initialize(config: unknown): void;
  render(id: string, source: string): Promise<{ svg: string }>;
}

const INVALID = "Ce schéma Mermaid n'a pas pu être dessiné : sa syntaxe est invalide.";
const TOO_LONG = "Ce schéma Mermaid est trop long pour être dessiné.";
const UNAVAILABLE = "Le dessin des schémas Mermaid est indisponible pour le moment.";

let counter = 0;

/** Import dynamique de la vraie bibliothèque (hors des tests : elle exige un DOM). */
export const loadMermaid = async (): Promise<MermaidApi> => (await import("mermaid")).default;

/** Dessine un schéma : la data URL d'une image SVG, ou un message clair en français. */
export async function renderMermaid(
  source: string,
  load: () => Promise<MermaidApi> = loadMermaid,
): Promise<{ ok: true; value: string } | { ok: false; error: string }> {
  if (source.length > MAX_MERMAID_SOURCE_LENGTH) return { ok: false, error: TOO_LONG };
  let mermaid: MermaidApi;
  try {
    mermaid = await load();
  } catch {
    return { ok: false, error: UNAVAILABLE };
  }
  try {
    mermaid.initialize(MERMAID_CONFIG);
    counter += 1;
    const { svg } = await mermaid.render(`livrable-mermaid-${counter}`, source);
    return {
      ok: true,
      value: `data:image/svg+xml;base64,${toBase64(new TextEncoder().encode(svg))}`,
    };
  } catch {
    return { ok: false, error: INVALID };
  }
}
