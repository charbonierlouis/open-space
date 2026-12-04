"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import type { DeliverableFile } from "../application/read-deliverable";
import { escapeHtml, highlightCode, languageOf } from "./deliverable-code";
import { CSV_PREVIEW_ROWS, parseCsv } from "./deliverable-csv";
import { HTML_FRAME_VIEWPORTS, htmlFrame, type HtmlFrameViewport } from "./deliverable-html-frame";
import { imageDataUrl } from "./deliverable-media";
import { renderMermaid } from "./deliverable-mermaid";
import { rendererFor } from "./deliverable-preview-view";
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
  const content = useMemo(
    () => (renderer === "json" ? prettyJson(text).text : text),
    [renderer, text],
  );
  const language = renderer === "json" ? "json" : renderer === "code" ? languageOf(path) : null;
  return <CodeBlock code={content} language={language} label="Contenu du fichier" />;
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
  const renderer = rendererFor(file.kind);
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
    case "download":
      return null;
  }
}
