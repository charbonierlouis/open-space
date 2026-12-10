"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import type { DeliverableFile } from "../application/read-deliverable";
import { escapeHtml, highlightCode, languageOf } from "./deliverable-code";
import { CSV_PREVIEW_ROWS, parseCsv } from "./deliverable-csv";
import { HTML_FRAME_VIEWPORTS, htmlFrame, type HtmlFrameViewport } from "./deliverable-html-frame";
import { componentFrame } from "./deliverable-component-frame";
import { convertDocx } from "./deliverable-docx";
import { convertXlsx, type SheetView } from "./deliverable-xlsx";
import { describeJson, parseJsonDocument, type JsonNodeView } from "./deliverable-json-tree";
import { imageDataUrl, mediaPlayback } from "./deliverable-media";
import { parseNotebook, type NotebookOutput } from "./deliverable-notebook";
import { renderMermaid } from "./deliverable-mermaid";
import { componentFailureText, rendererFor } from "./deliverable-preview-view";
import { parseSubtitles } from "./deliverable-subtitles";
import { decodeText, prettyJson } from "./deliverable-text";

/**
 * Rendus du contenu d'un livrable (#124). Le contenu vient d'un agent : il n'est jamais fiable.
 *  - HTML : `<iframe sandbox="allow-scripts">` sans `allow-same-origin`, `srcdoc` avec sa CSP (voir
 *    `deliverable-html-frame.ts`) ;
 *  - images (SVG compris) et schémas Mermaid : `<img src="data:…">`, jamais insérés dans le DOM ;
 *  - Markdown : éléments React assainis (`deliverable-markdown.ts`) ;
 *  - PDF : lecteur du navigateur sur une adresse `blob:` ;
 *  - code : seul le balisage de highlight.js est injecté, le contenu y est échappé.
 */

const TOKEN_COLORS =
  "[&_.hljs-keyword]:text-[#7C3AED] [&_.hljs-built_in]:text-[#0F766E] [&_.hljs-string]:text-[#15803D] " +
  "[&_.hljs-number]:text-[#B45309] [&_.hljs-comment]:text-[#5B5A66] [&_.hljs-comment]:italic " +
  "[&_.hljs-title]:text-[#1D4ED8] [&_.hljs-attr]:text-[#1D4ED8] [&_.hljs-literal]:text-[#B45309] " +
  "[&_.hljs-tag]:text-[#9F1239] [&_.hljs-name]:text-[#9F1239] [&_.hljs-attribute]:text-[#1D4ED8]";

const PANE = "min-h-0 flex-1 overflow-auto rounded-2xl border border-[#E6E3DC] bg-white";

/** Zone défilante au clavier (Tab, flèches), nommée pour les lecteurs d'écran. */
function Scroller({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="region" aria-label={label} tabIndex={0} className={`${PANE} ${FOCUS_RING}`}>
      {children}
    </div>
  );
}

/** Code coloré : texte échappé tout de suite, coloré dès que highlight.js est chargé. */
function CodeBlock({
  code,
  language,
  label,
}: {
  code: string;
  language: string | null;
  label: string;
}) {
  const [done, setDone] = useState<{ code: string; language: string | null; html: string } | null>(
    null,
  );
  useEffect(() => {
    let active = true;
    void highlightCode(code, language).then((html) => {
      if (active) setDone({ code, language, html });
    });
    return () => {
      active = false;
    };
  }, [code, language]);
  const html = done?.code === code && done.language === language ? done.html : escapeHtml(code);
  return (
    <Scroller label={label}>
      <pre
        className={`p-4 font-mono text-[13px] leading-relaxed break-words whitespace-pre-wrap text-[#1C1B22] ${TOKEN_COLORS}`}
      >
        {/* Contenu échappé (`escapeHtml`) ou produit par highlight.js, qui échappe le code. */}
        <code dangerouslySetInnerHTML={{ __html: html }} />
      </pre>
    </Scroller>
  );
}

const TOGGLE =
  "min-h-11 rounded-xl px-3 text-sm font-bold aria-pressed:bg-[#1C1B22] aria-pressed:text-white " +
  "bg-[#F1EFEA] text-[#1C1B22] hover:bg-zinc-200 aria-pressed:hover:bg-[#1C1B22] " +
  FOCUS_RING;

function HtmlPreview({ file, title }: { file: DeliverableFile; title: string }) {
  const [tab, setTab] = useState<"preview" | "code">("preview");
  const [viewport, setViewport] = useState<HtmlFrameViewport>("desktop");
  const source = useMemo(() => decodeText(file.data), [file]);
  const frame = useMemo(
    () => htmlFrame({ html: source, title, viewport }),
    [source, title, viewport],
  );
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Affichage" className="flex gap-1">
          <button
            type="button"
            aria-pressed={tab === "preview"}
            onClick={() => setTab("preview")}
            className={TOGGLE}
          >
            Aperçu
          </button>
          <button
            type="button"
            aria-pressed={tab === "code"}
            onClick={() => setTab("code")}
            className={TOGGLE}
          >
            Code
          </button>
        </div>
        {tab === "preview" && (
          <div role="group" aria-label="Largeur de l'aperçu" className="flex gap-1">
            {(Object.keys(HTML_FRAME_VIEWPORTS) as HtmlFrameViewport[]).map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={viewport === id}
                onClick={() => setViewport(id)}
                className={TOGGLE}
              >
                {HTML_FRAME_VIEWPORTS[id].label}
              </button>
            ))}
          </div>
        )}
      </div>
      {tab === "preview" ? (
        <div className="flex min-h-[20rem] flex-1 justify-center overflow-auto rounded-2xl border border-[#E6E3DC] bg-[#F1EFEA] p-2">
          <iframe
            title={frame.title}
            sandbox={frame.sandbox}
            srcDoc={frame.srcdoc}
            referrerPolicy={frame.referrerPolicy}
            style={{ width: frame.width }}
            className="h-full min-h-[18rem] max-w-full rounded-xl bg-white"
          />
        </div>
      ) : (
        <CodeBlock code={source} language="xml" label="Code HTML" />
      )}
    </div>
  );
}

// Chargé à la demande : `react-markdown` et `remark-gfm` restent hors du bundle initial.
const MarkdownBody = dynamic(
  () => import("./deliverable-markdown-body").then((module) => module.MarkdownBody),
  {
    loading: () => (
      <p role="status" className="p-5 text-sm">
        Chargement du document…
      </p>
    ),
  },
);

function MarkdownPreview({ file }: { file: DeliverableFile }) {
  const source = useMemo(() => decodeText(file.data), [file]);
  return (
    <Scroller label="Document">
      <div
        className={
          "p-5 text-sm leading-relaxed break-words text-[#1C1B22] [&_a]:font-bold [&_a]:text-[#4338CA] [&_a]:underline " +
          "[&_blockquote]:border-l-4 [&_blockquote]:border-[#D4D4DE] [&_blockquote]:pl-3 [&_code]:rounded [&_code]:bg-[#F1EFEA] [&_code]:px-1 " +
          "[&_h1]:mb-3 [&_h1]:text-2xl [&_h1]:font-bold [&_h2]:mt-5 [&_h2]:mb-2 [&_h2]:text-xl [&_h2]:font-bold " +
          "[&_h3]:mt-4 [&_h3]:mb-2 [&_h3]:text-base [&_h3]:font-bold [&_ol]:list-decimal [&_ol]:pl-6 [&_p]:my-2 " +
          "[&_pre]:overflow-x-auto [&_pre]:rounded-xl [&_pre]:bg-[#F1EFEA] [&_pre]:p-3 [&_table]:my-3 [&_table]:border-collapse " +
          "[&_td]:border [&_td]:border-[#D4D4DE] [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:border-[#D4D4DE] [&_th]:bg-[#F1EFEA] " +
          "[&_th]:px-2 [&_th]:py-1 [&_ul]:list-disc [&_ul]:pl-6"
        }
      >
        <MarkdownBody source={source} />
      </div>
    </Scroller>
  );
}

function ImagePreview({ file, title }: { file: DeliverableFile; title: string }) {
  const url = useMemo(() => imageDataUrl(file), [file]);
  if (url === null) return <p className="text-sm">Cette image ne peut pas être affichée.</p>;
  return (
    <div className={`${PANE} flex items-center justify-center bg-[#F1EFEA] p-3`}>
      {/* Data URL base64 : un SVG n'est jamais inséré dans la page, ses scripts restent inertes. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt={title} className="max-h-full max-w-full object-contain" />
    </div>
  );
}

function MermaidPreview({ file, title }: { file: DeliverableFile; title: string }) {
  const source = useMemo(() => decodeText(file.data), [file]);
  const [done, setDone] = useState<{
    source: string;
    result: { ok: true; value: string } | { ok: false; error: string };
  } | null>(null);
  useEffect(() => {
    let active = true;
    void renderMermaid(source).then((result) => {
      if (active) setDone({ source, result });
    });
    return () => {
      active = false;
    };
  }, [source]);
  const result = done?.source === source ? done.result : null;
  if (result === null)
    return (
      <p role="status" className="text-sm">
        Dessin du schéma…
      </p>
    );
  if (!result.ok) {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-2">
        <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm font-medium text-red-800">
          {result.error}
        </p>
        <CodeBlock code={source} language={null} label="Source du schéma" />
      </div>
    );
  }
  return (
    <div className={`${PANE} flex items-center justify-center p-3`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={result.value}
        alt={`Schéma : ${title}`}
        className="max-h-full max-w-full object-contain"
      />
    </div>
  );
}

function CsvPreview({ file, title }: { file: DeliverableFile; title: string }) {
  const table = useMemo(() => parseCsv(decodeText(file.data)), [file]);
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      {table.truncated && (
        <p role="status" className="text-sm font-medium text-[#92400E]">
          Les {CSV_PREVIEW_ROWS} premières lignes sur {table.totalRows}. Le fichier complet est sur
          votre ordinateur.
        </p>
      )}
      <Scroller label={`Tableau : ${title}`}>
        <table className="w-full border-collapse text-left text-sm">
          <caption className="sr-only">
            {title} : {table.totalRows} lignes
          </caption>
          <thead className="sticky top-0 bg-[#F1EFEA]">
            <tr>
              {table.header.map((cell, index) => (
                <th
                  key={index}
                  scope="col"
                  className="border-b border-[#D4D4DE] px-3 py-2 font-bold"
                >
                  {cell}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row, rowIndex) => (
              <tr key={rowIndex} className="even:bg-[#FAF9F6]">
                {row.map((cell, index) => (
                  <td key={index} className="border-b border-[#EEEBE4] px-3 py-1.5 align-top">
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {table.header.length === 0 && <p className="p-4 text-sm">Ce fichier est vide.</p>}
      </Scroller>
    </div>
  );
}

function SubtitlesPreview({ file, title }: { file: DeliverableFile; title: string }) {
  const { cues, truncated } = useMemo(() => parseSubtitles(decodeText(file.data)), [file]);
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <Scroller label={`Sous-titres : ${title}`}>
        {cues.length === 0 ? (
          <p className="p-4 text-sm">{"Aucune réplique n'a été trouvée dans ce fichier."}</p>
        ) : (
          <ol className="divide-y divide-[#EEEBE4]">
            {cues.map((cue, index) => (
              <li key={index} className="flex gap-4 px-4 py-2.5 text-sm">
                <span className="w-28 shrink-0 font-mono text-xs text-[#4B4A55]">
                  <time>{cue.start}</time> → <time>{cue.end}</time>
                </span>
                <span className="break-words whitespace-pre-wrap">{cue.text}</span>
              </li>
            ))}
          </ol>
        )}
      </Scroller>
      {truncated && (
        <p role="status" className="text-sm font-medium text-[#92400E]">
          Les premières répliques seulement sont affichées.
        </p>
      )}
    </div>
  );
}

function PdfPreview({ file, title }: { file: DeliverableFile; title: string }) {
  // Adresse `blob:` créée à la pose du cadre et révoquée à son retrait : le contenu ne quitte pas
  // le navigateur. Le rappel est mémoïsé sur `file` : sans cela, chaque rendu recréerait l'adresse et
  // rechargerait le lecteur. Le type MIME est « application/pdf » (table), jamais déduit du contenu.
  const attach = useCallback(
    (frame: HTMLIFrameElement | null) => {
      if (!frame) return;
      const url = URL.createObjectURL(
        new Blob([file.data as BlobPart], { type: "application/pdf" }),
      );
      frame.src = url;
      return () => URL.revokeObjectURL(url);
    },
    [file],
  );
  return (
    <iframe
      title={`Lecteur PDF : ${title}`}
      referrerPolicy="no-referrer"
      ref={attach}
      className={`${PANE} min-h-[24rem] w-full`}
    />
  );
}

function TextPreview({
  file,
  path,
  renderer,
}: {
  file: DeliverableFile;
  path: string;
  renderer: "json" | "code" | "text";
}) {
  const text = useMemo(() => decodeText(file.data), [file]);
  const tree = useMemo(
    () => (renderer === "json" ? parseJsonDocument(text) : null),
    [renderer, text],
  );
  const [tab, setTab] = useState<"tree" | "text">("tree");
  // Le texte indenté n'est calculé que pour l'onglet Texte (ou si l'arbre est impossible) : sur un
  // gros JSON, ce serait un second passage inutile en mode Arbre.
  const showText = renderer !== "json" || tab === "text" || !tree?.ok;
  const content = useMemo(() => {
    if (!showText) return "";
    if (renderer !== "json") return text;
    return tree?.ok ? JSON.stringify(tree.value, null, 2) : prettyJson(text).text;
  }, [showText, renderer, text, tree]);
  if (tree?.ok) {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-2">
        <div role="group" aria-label="Affichage" className="flex gap-1">
          <button
            type="button"
            aria-pressed={tab === "tree"}
            onClick={() => setTab("tree")}
            className={TOGGLE}
          >
            Arbre
          </button>
          <button
            type="button"
            aria-pressed={tab === "text"}
            onClick={() => setTab("text")}
            className={TOGGLE}
          >
            Texte
          </button>
        </div>
        {tab === "tree" ? (
          <Scroller label="Arbre JSON">
            <div className="p-3 font-mono text-[13px]">
              <JsonNode name={null} value={tree.value} open />
            </div>
          </Scroller>
        ) : (
          <CodeBlock code={content} language="json" label="Contenu du fichier" />
        )}
      </div>
    );
  }
  const language = renderer === "json" ? "json" : renderer === "code" ? languageOf(path) : null;
  return <CodeBlock code={content} language={language} label="Contenu du fichier" />;
}

const JSON_COLORS: Record<string, string> = {
  string: "text-[#15803D]",
  number: "text-[#B45309]",
  boolean: "text-[#7C3AED]",
  null: "text-[#5B5A66]",
};

/** Nœud d'arbre JSON : `<details>` natif (clavier : Entrée / Espace), enfants construits à l'ouverture. */
function JsonNode({
  name,
  value,
  open = false,
}: {
  name: string | null;
  value: unknown;
  open?: boolean;
}) {
  const node: JsonNodeView = useMemo(() => describeJson(value), [value]);
  const [expanded, setExpanded] = useState(open);
  const label = name === null ? null : <span className="font-bold text-[#1D4ED8]">{name}</span>;
  if (!("entries" in node)) {
    return (
      <div className="py-0.5 pl-5 break-words">
        {label}
        {label && ": "}
        <span className={JSON_COLORS[node.kind]}>{node.text}</span>
      </div>
    );
  }
  return (
    <details
      open={expanded}
      onToggle={(event) => setExpanded(event.currentTarget.open)}
      className="py-0.5"
    >
      <summary className={`cursor-pointer rounded ${FOCUS_RING}`}>
        {label}
        {label && ": "}
        <span className="text-[#4B4A55]">
          {node.kind === "array" ? "[" : "{"} {node.summary} {node.kind === "array" ? "]" : "}"}
        </span>
      </summary>
      {expanded && (
        <div className="ml-4 border-l border-[#E6E3DC] pl-2">
          {node.entries.map((entry) => (
            <JsonNode key={entry.key} name={entry.key} value={entry.value} />
          ))}
          {node.hidden > 0 && (
            <p className="py-0.5 pl-5 text-[#92400E]">… {node.hidden} autres non affichés</p>
          )}
        </div>
      )}
    </details>
  );
}

function ComponentPreview({ file, title }: { file: DeliverableFile; title: string }) {
  const [tab, setTab] = useState<"preview" | "code">("preview");
  const source = useMemo(() => decodeText(file.data), [file]);
  const component = file.component;
  const frame = useMemo(
    () =>
      component?.status === "compiled" ? componentFrame({ bundle: component.bundle, title }) : null,
    [component, title],
  );
  const failure =
    component?.status === "failed"
      ? componentFailureText(component.error)
      : component?.status === "compiled" && frame === null
        ? componentFailureText({ reason: "corrupted" })
        : null;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div role="group" aria-label="Affichage" className="flex gap-1">
        <button
          type="button"
          aria-pressed={tab === "preview"}
          onClick={() => setTab("preview")}
          className={TOGGLE}
        >
          Aperçu
        </button>
        <button
          type="button"
          aria-pressed={tab === "code"}
          onClick={() => setTab("code")}
          className={TOGGLE}
        >
          Code
        </button>
      </div>
      {tab === "code" ? (
        <CodeBlock code={source} language="typescript" label="Code du composant" />
      ) : frame ? (
        <div className="flex min-h-[20rem] flex-1 overflow-auto rounded-2xl border border-[#E6E3DC] bg-white">
          <iframe
            title={frame.title}
            sandbox={frame.sandbox}
            srcDoc={frame.srcdoc}
            referrerPolicy={frame.referrerPolicy}
            className="h-full min-h-[18rem] w-full"
          />
        </div>
      ) : (
        <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-5 text-red-900">
          <p className="text-base font-bold">{failure?.title}</p>
          <p className="mt-1 text-sm break-words whitespace-pre-wrap">{failure?.text}</p>
        </div>
      )}
    </div>
  );
}

function DocxPreview({ file, title }: { file: DeliverableFile; title: string }) {
  const [done, setDone] = useState<{
    file: DeliverableFile;
    result: { ok: true; value: string } | { ok: false; error: string };
  } | null>(null);
  useEffect(() => {
    let active = true;
    // mammoth et DOMPurify ne sont chargés qu'ici, à l'ouverture d'un document Word.
    void convertDocx(file.data).then((result) => {
      if (active) setDone({ file, result });
    });
    return () => {
      active = false;
    };
  }, [file]);
  const result = done?.file === file ? done.result : null;
  if (result === null)
    return (
      <p role="status" className="text-sm">
        Conversion du document…
      </p>
    );
  if (!result.ok)
    return (
      <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm font-medium text-red-800">
        {result.error}
      </p>
    );
  return (
    <Scroller label={`Document : ${title}`}>
      <div
        className="p-5 text-sm leading-relaxed break-words text-[#1C1B22] [&_a]:font-bold [&_a]:text-[#4338CA] [&_a]:underline [&_h1]:mb-3 [&_h1]:text-2xl [&_h1]:font-bold [&_h2]:mt-5 [&_h2]:mb-2 [&_h2]:text-xl [&_h2]:font-bold [&_h3]:mt-4 [&_h3]:mb-2 [&_h3]:font-bold [&_img]:max-w-full [&_ol]:list-decimal [&_ol]:pl-6 [&_p]:my-2 [&_table]:my-3 [&_table]:border-collapse [&_td]:border [&_td]:border-[#D4D4DE] [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:border-[#D4D4DE] [&_th]:px-2 [&_th]:py-1 [&_ul]:list-disc [&_ul]:pl-6"
        // HTML produit par mammoth puis assaini par DOMPurify (liste fermée de balises, aucun script).
        dangerouslySetInnerHTML={{ __html: result.value }}
      />
    </Scroller>
  );
}

function SheetTable({ sheet }: { sheet: SheetView }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      {sheet.truncated && (
        <p role="status" className="text-sm font-medium text-[#92400E]">
          Les {sheet.rows.length} premières lignes sur {sheet.totalRows}. Le classeur complet est
          sur votre ordinateur.
        </p>
      )}
      <Scroller label={`Feuille : ${sheet.name}`}>
        {sheet.header.length === 0 ? (
          <p className="p-4 text-sm">Cette feuille est vide.</p>
        ) : (
          <table className="w-full border-collapse text-left text-sm">
            <caption className="sr-only">
              {sheet.name} : {sheet.totalRows} lignes
            </caption>
            <thead className="sticky top-0 bg-[#F1EFEA]">
              <tr>
                {sheet.header.map((cell, index) => (
                  <th
                    key={index}
                    scope="col"
                    className="border-b border-[#D4D4DE] px-3 py-2 font-bold"
                  >
                    {cell}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sheet.rows.map((row, rowIndex) => (
                <tr key={rowIndex} className="even:bg-[#FAF9F6]">
                  {row.map((cell, index) => (
                    <td key={index} className="border-b border-[#EEEBE4] px-3 py-1.5 align-top">
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Scroller>
    </div>
  );
}

function XlsxPreview({ file }: { file: DeliverableFile }) {
  const [done, setDone] = useState<{
    file: DeliverableFile;
    result: { ok: true; value: SheetView[] } | { ok: false; error: string };
  } | null>(null);
  const [selected, setSelected] = useState(0);
  useEffect(() => {
    let active = true;
    // `read-excel-file` n'est chargé qu'ici, à l'ouverture d'un classeur.
    void convertXlsx(file.data).then((result) => {
      if (active) setDone({ file, result });
    });
    return () => {
      active = false;
    };
  }, [file]);
  const result = done?.file === file ? done.result : null;
  if (result === null)
    return (
      <p role="status" className="text-sm">
        Conversion du classeur…
      </p>
    );
  if (!result.ok)
    return (
      <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm font-medium text-red-800">
        {result.error}
      </p>
    );
  const sheets = result.value;
  const sheet = sheets[Math.min(selected, sheets.length - 1)];
  if (!sheet) return <p className="text-sm">Ce classeur ne contient aucune feuille.</p>;
  const onKeyDown = (event: React.KeyboardEvent) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    const target =
      event.key === "Home" ? 0 : event.key === "End" ? sheets.length - 1 : selected + step;
    if (target === selected || target < 0 || target >= sheets.length) return;
    event.preventDefault();
    setSelected(target);
    document.getElementById(`feuille-${target}`)?.focus();
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      {sheets.length > 1 && (
        <div
          role="tablist"
          aria-label="Feuilles du classeur"
          onKeyDown={onKeyDown}
          className="flex gap-1 overflow-x-auto"
        >
          {sheets.map((s, index) => (
            <button
              key={index}
              id={`feuille-${index}`}
              type="button"
              role="tab"
              aria-selected={index === selected}
              aria-controls="feuille-panneau"
              tabIndex={index === selected ? 0 : -1}
              onClick={() => setSelected(index)}
              className={`min-h-11 shrink-0 rounded-xl px-3 text-sm font-bold ${FOCUS_RING} ${
                index === selected
                  ? "bg-[#1C1B22] text-white"
                  : "bg-[#F1EFEA] text-[#1C1B22] hover:bg-zinc-200"
              }`}
            >
              {s.name}
            </button>
          ))}
        </div>
      )}
      <div
        id="feuille-panneau"
        role={sheets.length > 1 ? "tabpanel" : undefined}
        aria-labelledby={sheets.length > 1 ? `feuille-${selected}` : undefined}
        className="flex min-h-0 flex-1 flex-col"
      >
        <SheetTable sheet={sheet} />
      </div>
    </div>
  );
}

function NotebookOutputView({ output }: { output: NotebookOutput }) {
  if (output.kind === "text") {
    return (
      <pre
        className={`overflow-x-auto rounded-lg p-2 font-mono text-xs whitespace-pre-wrap ${
          output.stream === "stderr" || output.stream === "error"
            ? "bg-red-50 text-red-900"
            : "bg-[#F5F3EF] text-[#1C1B22]"
        }`}
      >
        {output.text}
      </pre>
    );
  }
  if (output.kind === "image") {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={output.src} alt="Sortie graphique de la cellule" className="max-w-full" />;
  }
  if (output.deferred) return <DeferredHtmlOutput html={output.html} />;
  return <HtmlOutputFrame html={output.html} />;
}

/** Au-delà du plafond de cadres du notebook : le cadre n'est créé qu'à la demande. */
function DeferredHtmlOutput({ html }: { html: string }) {
  const [shown, setShown] = useState(false);
  if (shown) return <HtmlOutputFrame html={html} />;
  return (
    <button type="button" onClick={() => setShown(true)} className={`${TOGGLE} self-start`}>
      Afficher la sortie
    </button>
  );
}

function HtmlOutputFrame({ html }: { html: string }) {
  // Sortie HTML : uniquement dans le cadre isolé (sandbox sans allow-same-origin, CSP sans réseau).
  const frame = htmlFrame({
    html,
    title: "Sortie HTML de la cellule",
    viewport: "desktop",
  });
  return (
    <iframe
      title={frame.title}
      sandbox={frame.sandbox}
      srcDoc={frame.srcdoc}
      referrerPolicy={frame.referrerPolicy}
      className="h-64 w-full rounded-lg border border-[#E6E3DC] bg-white"
    />
  );
}

function NotebookPreview({ file }: { file: DeliverableFile }) {
  const parsed = useMemo(() => parseNotebook(decodeText(file.data)), [file]);
  if (!parsed.ok) {
    return (
      <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm font-medium text-red-800">
        {parsed.error}
      </p>
    );
  }
  const { cells, language, truncated } = parsed.value;
  return (
    <Scroller label="Notebook">
      <ol className="flex flex-col gap-3 p-4">
        {cells.map((cell, index) => (
          <li key={index} className="flex flex-col gap-2">
            {cell.kind === "markdown" ? (
              <div className="text-sm leading-relaxed break-words [&_h1]:text-2xl [&_h1]:font-bold [&_h2]:text-xl [&_h2]:font-bold [&_ul]:list-disc [&_ul]:pl-6">
                <MarkdownBody source={cell.source} />
              </div>
            ) : (
              <>
                <pre className="overflow-x-auto rounded-lg bg-[#F1EFEA] p-2 font-mono text-xs whitespace-pre-wrap">
                  <code>{cell.source}</code>
                </pre>
                {cell.kind === "code" &&
                  cell.outputs.map((output, outputIndex) => (
                    <NotebookOutputView key={outputIndex} output={output} />
                  ))}
              </>
            )}
          </li>
        ))}
      </ol>
      {language && <p className="px-4 pb-3 text-xs text-[#4B4A55]">Langage : {language}</p>}
      {truncated && (
        <p role="status" className="px-4 pb-3 text-sm font-medium text-[#92400E]">
          Les premières cellules seulement sont affichées.
        </p>
      )}
    </Scroller>
  );
}

function MediaPreview({ file, title }: { file: DeliverableFile; title: string }) {
  const playback = mediaPlayback(file);
  // Adresse `blob:` créée à la pose du lecteur et révoquée à son retrait (fermeture de l'aperçu) ;
  // type MIME de la table partagée. Mémoïsé sur `file` pour ne pas recharger le lecteur.
  const attach = useCallback(
    (element: HTMLMediaElement | null) => {
      if (!element || !playback) return;
      const url = URL.createObjectURL(new Blob([file.data as BlobPart], { type: playback.mime }));
      element.src = url;
      return () => URL.revokeObjectURL(url);
    },
    [file, playback],
  );
  if (!playback) return <p className="text-sm">Ce média ne peut pas être lu.</p>;
  return (
    <div className={`${PANE} flex items-center justify-center bg-[#F1EFEA] p-3`}>
      {playback.element === "audio" ? (
        <audio controls ref={attach} aria-label={title} className="w-full max-w-xl" />
      ) : (
        <video controls ref={attach} aria-label={title} className="max-h-full max-w-full" />
      )}
    </div>
  );
}

/** Fiche des types sans aperçu : un seul geste, « Télécharger ». */
export function DownloadCard({
  title,
  detail,
  onDownload,
  busy,
}: {
  title: string;
  detail: string;
  onDownload: () => void;
  busy: boolean;
}) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-[#D4D4DE] bg-[#FAF9F6] p-8 text-center">
      <p className="text-base font-bold break-words">{title}</p>
      <p className="max-w-sm text-sm text-[#4B4A55]">{detail}</p>
      <button
        type="button"
        disabled={busy}
        onClick={onDownload}
        className={`min-h-11 rounded-xl bg-[#4338CA] px-5 text-sm font-extrabold text-white enabled:hover:bg-[#3730A3] disabled:opacity-50 ${FOCUS_RING}`}
      >
        {busy ? "Préparation…" : "Télécharger"}
      </button>
    </div>
  );
}

/** Contenu lu d'un livrable, rendu selon son type. */
export function DeliverableContent({
  file,
  path,
  title,
}: {
  file: DeliverableFile;
  path: string;
  title: string;
}) {
  const renderer = rendererFor(file.kind, file);
  switch (renderer) {
    case "html":
      return <HtmlPreview file={file} title={title} />;
    case "markdown":
      return <MarkdownPreview file={file} />;
    case "mermaid":
      return <MermaidPreview file={file} title={title} />;
    case "image":
      return <ImagePreview file={file} title={title} />;
    case "csv":
      return <CsvPreview file={file} title={title} />;
    case "subtitles":
      return <SubtitlesPreview file={file} title={title} />;
    case "pdf":
      return <PdfPreview file={file} title={title} />;
    case "json":
    case "code":
    case "text":
      return <TextPreview file={file} path={path} renderer={renderer} />;
    case "docx":
      return <DocxPreview file={file} title={title} />;
    case "xlsx":
      return <XlsxPreview file={file} />;
    case "notebook":
      return <NotebookPreview file={file} />;
    case "audio":
    case "video":
      return <MediaPreview file={file} title={title} />;
    case "component":
      return <ComponentPreview file={file} title={title} />;
    case "download":
      return null;
  }
}
