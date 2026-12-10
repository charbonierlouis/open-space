import { describe, expect, it } from "vitest";
import {
  MAX_NOTEBOOK_CELLS,
  MAX_NOTEBOOK_HTML_FRAMES,
  parseNotebook,
  type Notebook,
} from "./deliverable-notebook";

const PNG = "iVBORw0KGgo=";

const notebook = (cells: unknown[], extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    nbformat: 4,
    nbformat_minor: 5,
    metadata: { language_info: { name: "python" } },
    cells,
    ...extra,
  });

const parse = (cells: unknown[], extra: Record<string, unknown> = {}): Notebook => {
  const result = parseNotebook(notebook(cells, extra));
  if (!result.ok) throw new Error(result.error);
  return result.value;
};

const code = (outputs: unknown[]) => ({
  cell_type: "code",
  execution_count: 3,
  source: ["print(1)\n", "x"],
  outputs,
});

describe("parseNotebook : cellules (#153)", () => {
  it("Markdown, code, brut ; la source en tableau est recollée", () => {
    const value = parse([
      { cell_type: "markdown", source: ["# Titre\n", "texte"] },
      code([]),
      { cell_type: "raw", source: "brut" },
    ]);
    expect(value.language).toBe("python");
    expect(value.cells).toEqual([
      { kind: "markdown", source: "# Titre\ntexte" },
      { kind: "code", source: "print(1)\nx", executionCount: 3, outputs: [] },
      { kind: "raw", source: "brut" },
    ]);
  });

  it("langage : celui du noyau à défaut de language_info", () => {
    const result = parseNotebook(
      JSON.stringify({ nbformat: 4, metadata: { kernelspec: { language: "julia" } }, cells: [] }),
    );
    expect(result.ok && result.value.language).toBe("julia");
  });

  it("une cellule de type inconnue est ignorée", () => {
    expect(
      parse([
        { cell_type: "magic", source: "x" },
        { cell_type: "raw", source: "y" },
      ]).cells,
    ).toHaveLength(1);
  });

  it.each([
    ["pas du JSON", "{x"],
    ["pas un objet", "[1]"],
    ["sans cellules", JSON.stringify({ nbformat: 4 })],
    ["ancien format (nbformat 3)", JSON.stringify({ nbformat: 3, worksheets: [] })],
  ])("%s : échec avec un message", (_name, text) => {
    const result = parseNotebook(text);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.error).toMatch(/notebook/i);
  });

  it("plus de MAX_NOTEBOOK_CELLS cellules : les premières seulement, signalé", () => {
    const cells = Array.from({ length: MAX_NOTEBOOK_CELLS + 5 }, () => ({
      cell_type: "raw",
      source: "x",
    }));
    const value = parse(cells);
    expect(value.cells).toHaveLength(MAX_NOTEBOOK_CELLS);
    expect(value.truncated).toBe(true);
  });
});

describe("parseNotebook : sorties (#153)", () => {
  it("flux et erreur : texte, séquences ANSI retirées", () => {
    const value = parse([
      code([
        { output_type: "stream", name: "stdout", text: ["a\n", "b"] },
        { output_type: "stream", name: "stderr", text: "e" },
        {
          output_type: "error",
          ename: "ValueError",
          evalue: "mauvais",
          traceback: ["\u001b[31mtrace\u001b[0m"],
        },
      ]),
    ]);
    const cell = value.cells[0];
    expect(cell?.kind === "code" && cell.outputs).toEqual([
      { kind: "text", stream: "stdout", text: "a\nb" },
      { kind: "text", stream: "stderr", text: "e" },
      { kind: "text", stream: "error", text: "trace" },
    ]);
  });

  it("résultat : image PNG en data URL, le texte brut est ignoré à côté", () => {
    const value = parse([
      code([
        {
          output_type: "display_data",
          data: { "image/png": [PNG.slice(0, 4), "\n", PNG.slice(4)], "text/plain": "<Figure>" },
        },
      ]),
    ]);
    const cell = value.cells[0];
    expect(cell?.kind === "code" && cell.outputs).toEqual([
      { kind: "image", src: `data:image/png;base64,${PNG}` },
    ]);
  });

  it.each([
    ["SVG : jamais affiché, même en image", { "image/svg+xml": "<svg onload='x()'/>" }],
    ["base64 invalide", { "image/png": "pas du base64 !" }],
    ["type d'image inconnu", { "image/tiff": PNG }],
  ])("%s : aucune image", (_name, data) => {
    const value = parse([code([{ output_type: "display_data", data }])]);
    const cell = value.cells[0];
    expect(cell?.kind === "code" && cell.outputs.some((o) => o.kind === "image")).toBe(false);
    expect(JSON.stringify(value)).not.toContain("data:image/svg");
  });

  it("le SVG retombe sur le texte brut de la même sortie", () => {
    const value = parse([
      code([
        {
          output_type: "display_data",
          data: { "image/svg+xml": "<svg/>", "text/plain": "<Figure size>" },
        },
      ]),
    ]);
    const cell = value.cells[0];
    expect(cell?.kind === "code" && cell.outputs).toEqual([
      { kind: "text", stream: "result", text: "<Figure size>" },
    ]);
  });

  it("sortie HTML : kind « html » (destinée au cadre isolé), jamais du texte ni du Markdown", () => {
    const html = "<table onclick='x()'><script>alert(1)</script></table>";
    const value = parse([
      code([{ output_type: "execute_result", data: { "text/html": [html], "text/plain": "t" } }]),
      { cell_type: "markdown", source: "<script>alert(2)</script>" },
    ]);
    const cell = value.cells[0];
    expect(cell?.kind === "code" && cell.outputs).toEqual([{ kind: "html", html }]);
    // Le Markdown reste une source : le rendu assaini (react-markdown) ne l'interprète pas comme HTML.
    expect(value.cells[1]).toEqual({ kind: "markdown", source: "<script>alert(2)</script>" });
  });

  it("une longue sortie texte est tronquée", () => {
    const value = parse([
      code([{ output_type: "stream", name: "stdout", text: "x".repeat(100_000) }]),
    ]);
    const cell = value.cells[0];
    const output = cell?.kind === "code" ? cell.outputs[0] : undefined;
    expect(output?.kind === "text" && output.text.length).toBeLessThan(25_000);
  });

  it("types de sortie inconnus ou mal formés : ignorés", () => {
    const value = parse([code([{ output_type: "weird" }, null, 3, { output_type: "stream" }])]);
    const cell = value.cells[0];
    expect(cell?.kind === "code" && cell.outputs).toEqual([]);
  });
});

describe("parseNotebook : plafond de cadres HTML (#153)", () => {
  const htmlOutputs = (count: number, withText: boolean) =>
    Array.from({ length: count }, (_, i) => ({
      output_type: "display_data",
      data: { "text/html": `<b>${i}</b>`, ...(withText && { "text/plain": `texte ${i}` }) },
    }));
  const outputs = (value: Notebook) =>
    value.cells.flatMap((cell) => (cell.kind === "code" ? cell.outputs : []));

  it("au-delà du plafond, une sortie HTML se replie sur son texte brut s'il existe", () => {
    const all = outputs(parse([code(htmlOutputs(15, true)), code(htmlOutputs(15, true))]));
    expect(all.filter((o) => o.kind === "html")).toHaveLength(MAX_NOTEBOOK_HTML_FRAMES);
    expect(all.slice(MAX_NOTEBOOK_HTML_FRAMES)).toEqual(
      Array.from({ length: 10 }, (_, i) => ({
        kind: "text",
        stream: "result",
        text: `texte ${i + 5}`,
      })),
    );
  });

  it("sans texte brut, la sortie reste en HTML mais différée : « Afficher la sortie » à la demande", () => {
    const all = outputs(parse([code(htmlOutputs(MAX_NOTEBOOK_HTML_FRAMES + 3, false))]));
    const frames = all.filter((o) => o.kind === "html");
    expect(frames).toHaveLength(MAX_NOTEBOOK_HTML_FRAMES + 3);
    expect(frames.filter((o) => o.kind === "html" && o.deferred === true)).toHaveLength(3);
    expect(
      frames.slice(0, MAX_NOTEBOOK_HTML_FRAMES).every((o) => o.kind === "html" && !o.deferred),
    ).toBe(true);
  });
});
