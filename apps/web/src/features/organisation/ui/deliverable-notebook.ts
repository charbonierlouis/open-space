import { err, ok, type Result } from "../domain/result";

/**
 * Notebook Jupyter (`.ipynb`) lu comme un modèle de vue (#153). Le fichier vient d'un agent : rien
 * n'est exécuté ni inséré tel quel dans la page.
 *  - Markdown : la source est rendue par le Markdown assaini du socle (jamais de HTML interprété) ;
 *  - sorties texte : texte brut, séquences ANSI retirées ;
 *  - images : seulement PNG, JPEG, GIF et WebP en `data:` base64 vérifié ; un SVG n'est jamais affiché ;
 *  - sorties HTML : `kind: "html"`, à n'afficher QUE dans le cadre isolé (`htmlFrame`), jamais dans la page.
 */

/** Cellules affichées au plus ; les suivantes sont comptées par `truncated`. */
export const MAX_NOTEBOOK_CELLS = 500;
const MAX_OUTPUTS_PER_CELL = 50;
/** Cadres HTML affichés d'emblée dans un notebook ; les suivants se replient sur le texte brut. */
export const MAX_NOTEBOOK_HTML_FRAMES = 20;
const MAX_OUTPUT_TEXT = 20_000;
const MAX_IMAGE_BASE64_LENGTH = 15_000_000;

export type NotebookOutput =
  | {
      readonly kind: "text";
      readonly stream: "stdout" | "stderr" | "error" | "result";
      readonly text: string;
    }
  | { readonly kind: "image"; readonly src: string }
  | {
      readonly kind: "html";
      readonly html: string;
      /** Au-delà du plafond de cadres : affiché seulement à la demande (« Afficher la sortie »). */
      readonly deferred?: true;
    };

export type NotebookCell =
  | { readonly kind: "markdown"; readonly source: string }
  | { readonly kind: "raw"; readonly source: string }
  | {
      readonly kind: "code";
      readonly source: string;
      readonly executionCount: number | null;
      readonly outputs: readonly NotebookOutput[];
    };

export interface Notebook {
  readonly language: string | null;
  readonly cells: readonly NotebookCell[];
  /** Le notebook a plus de `MAX_NOTEBOOK_CELLS` cellules : seules les premières sont gardées. */
  readonly truncated: boolean;
}

const IMAGE_MIMES = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
// Séquences d'échappement ANSI (couleurs des traces d'erreur).
const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Texte multiligne de Jupyter : une chaîne, ou un tableau de lignes à recoller. */
function joined(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (Array.isArray(value) && value.every((part) => typeof part === "string")) {
    return (value as string[]).join("");
  }
  return null;
}

function clip(text: string): string {
  return text.length > MAX_OUTPUT_TEXT ? `${text.slice(0, MAX_OUTPUT_TEXT)}…` : text;
}

function textOutput(
  stream: "stdout" | "stderr" | "error" | "result",
  text: string,
): NotebookOutput {
  return { kind: "text", stream, text: clip(text.replace(ANSI, "")) };
}

function imageOutput(data: Record<string, unknown>): NotebookOutput | null {
  for (const mime of IMAGE_MIMES) {
    const raw = joined(data[mime]);
    if (raw === null) continue;
    const base64 = raw.replace(/\s+/g, "");
    if (base64.length > MAX_IMAGE_BASE64_LENGTH || !BASE64.test(base64)) continue;
    return { kind: "image", src: `data:${mime};base64,${base64}` };
  }
  return null;
}

function outputOf(raw: unknown, frames: { left: number }): NotebookOutput | null {
  if (!isRecord(raw)) return null;
  switch (raw.output_type) {
    case "stream": {
      const text = joined(raw.text);
      if (text === null) return null;
      return textOutput(raw.name === "stderr" ? "stderr" : "stdout", text);
    }
    case "error": {
      const trace = joined(raw.traceback);
      const text = trace ?? `${String(raw.ename ?? "Erreur")} : ${String(raw.evalue ?? "")}`;
      return textOutput("error", text);
    }
    case "display_data":
    case "execute_result": {
      if (!isRecord(raw.data)) return null;
      const image = imageOutput(raw.data);
      if (image) return image;
      const html = joined(raw.data["text/html"]);
      const text = joined(raw.data["text/plain"]);
      if (html !== null && html !== "") {
        if (frames.left > 0) {
          frames.left -= 1;
          return { kind: "html", html };
        }
        return text === null ? { kind: "html", html, deferred: true } : textOutput("result", text);
      }
      return text === null ? null : textOutput("result", text);
    }
    default:
      return null;
  }
}

function cellOf(raw: unknown, frames: { left: number }): NotebookCell | null {
  if (!isRecord(raw)) return null;
  const source = joined(raw.source) ?? "";
  switch (raw.cell_type) {
    case "markdown":
      return { kind: "markdown", source };
    case "raw":
      return { kind: "raw", source };
    case "code": {
      const outputs = (Array.isArray(raw.outputs) ? raw.outputs : [])
        .slice(0, MAX_OUTPUTS_PER_CELL)
        .map((output) => outputOf(output, frames))
        .filter((output): output is NotebookOutput => output !== null);
      return {
        kind: "code",
        source,
        executionCount: typeof raw.execution_count === "number" ? raw.execution_count : null,
        outputs,
      };
    }
    default:
      return null;
  }
}

const INVALID = "Ce fichier n'est pas un notebook Jupyter lisible (format 4 attendu).";

export function parseNotebook(text: string): Result<Notebook, string> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return err(INVALID);
  }
  if (!isRecord(parsed) || typeof parsed.nbformat !== "number" || parsed.nbformat < 4) {
    return err(INVALID);
  }
  if (!Array.isArray(parsed.cells)) return err(INVALID);
  const metadata = isRecord(parsed.metadata) ? parsed.metadata : {};
  const info = isRecord(metadata.language_info) ? metadata.language_info : {};
  const kernel = isRecord(metadata.kernelspec) ? metadata.kernelspec : {};
  const language =
    typeof info.name === "string"
      ? info.name
      : typeof kernel.language === "string"
        ? kernel.language
        : null;
  const frames = { left: MAX_NOTEBOOK_HTML_FRAMES };
  const cells = parsed.cells
    .slice(0, MAX_NOTEBOOK_CELLS)
    .map((cell) => cellOf(cell, frames))
    .filter((cell): cell is NotebookCell => cell !== null);
  return ok({ language, cells, truncated: parsed.cells.length > MAX_NOTEBOOK_CELLS });
}
