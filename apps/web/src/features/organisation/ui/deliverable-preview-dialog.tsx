"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { SubDialog } from "@/shared/ui/sub-dialog";
import { ok } from "../domain/result";
import type { TaskDeliverable } from "../domain/deliverable";
import { useDeliverableAccess } from "./deliverable-access-context";
import { saveDeliverable } from "./deliverable-download";
import { kindLabel } from "./deliverable-gallery-view";
import { listKeyTarget } from "./deliverable-list-keys";
import {
  formatBytes,
  previewView,
  revealFailureMessage,
  type PreviewView,
} from "./deliverable-preview-view";
import { DeliverableContent, DownloadCard } from "./deliverable-renderers";
import { useDeliverableContent } from "./use-deliverable-content";

const ACTION =
  "min-h-11 rounded-xl border border-[#D4D4DE] bg-white px-4 text-sm font-extrabold text-[#1C1B22] " +
  `enabled:hover:bg-zinc-100 disabled:opacity-50 ${FOCUS_RING}`;
const PRIMARY =
  "min-h-11 rounded-xl bg-[#4338CA] px-4 text-sm font-extrabold text-white enabled:hover:bg-[#3730A3] " +
  `disabled:opacity-50 ${FOCUS_RING}`;

function Message({
  view,
  onRetry,
  onReveal,
}: {
  view: Extract<PreviewView, { type: "message" }>;
  onRetry: () => void;
  onReveal: () => void;
}) {
  return (
    <div
      role={view.tone === "error" ? "alert" : "status"}
      className={`flex flex-1 flex-col items-center justify-center gap-3 rounded-2xl border p-8 text-center ${
        view.tone === "error"
          ? "border-red-200 bg-red-50 text-red-900"
          : "border-[#E6E3DC] bg-[#FAF9F6] text-[#1C1B22]"
      }`}
    >
      <p className="text-base font-bold">{view.title}</p>
      <p className="max-w-md text-sm">{view.text}</p>
      {(view.canRetry || view.canReveal) && (
        <div className="flex flex-wrap justify-center gap-2">
          {view.canRetry && (
            <button type="button" onClick={onRetry} className={PRIMARY}>
              Réessayer
            </button>
          )}
          {view.canReveal && (
            <button type="button" onClick={onReveal} className={ACTION}>
              Voir dans le dossier
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Aperçu d'un livrable : en-tête, actions (Télécharger, Voir dans le dossier, Ouvrir la tâche) et rendu. */
function PreviewPane({
  deliverable,
  onOpenTask,
}: {
  deliverable: TaskDeliverable;
  onOpenTask: ((taskId: string) => void) | undefined;
}) {
  const { linked, read, reveal } = useDeliverableAccess();
  const { load, retry } = useDeliverableContent(deliverable);
  const [busy, setBusy] = useState<"download" | "reveal" | null>(null);
  const [notice, setNotice] = useState<{ kind: "error" | "ok"; text: string } | null>(null);
  const view = previewView({ deliverable, linked, load });
  const ready = view.type === "content";

  const fail = (text: string) => setNotice({ kind: "error", text });

  const download = async () => {
    setBusy("download");
    setNotice(null);
    const result = load.status === "ready" ? ok(load.file) : await read(deliverable);
    setBusy(null);
    if (result.ok) saveDeliverable(deliverable.path, result.value);
    else
      fail("Ce livrable n'a pas pu être téléchargé : il n'a pas pu être lu sur votre ordinateur.");
  };

  const showInFolder = async () => {
    setBusy("reveal");
    setNotice(null);
    const result = await reveal(deliverable);
    setBusy(null);
    setNotice(
      result.ok
        ? { kind: "ok", text: "Le dossier est ouvert sur votre ordinateur." }
        : { kind: "error", text: revealFailureMessage(result.error.reason) },
    );
  };

  return (
    <section aria-label="Aperçu du livrable" className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-1 text-sm text-[#4B4A55] max-sm:basis-full">
          <span className="font-bold text-[#1C1B22]">{kindLabel(deliverable.kind)}</span> ·{" "}
          {formatBytes(deliverable.bytes)} ·{" "}
          <span className="font-mono text-xs break-all">{deliverable.path}</span>
        </p>
        <button
          type="button"
          disabled={!ready || busy !== null}
          onClick={() => void download()}
          className={PRIMARY}
        >
          Télécharger
        </button>
        <button
          type="button"
          disabled={!linked || busy !== null}
          onClick={() => void showInFolder()}
          className={ACTION}
        >
          Voir dans le dossier
        </button>
        {onOpenTask && (
          <button type="button" onClick={() => onOpenTask(deliverable.taskId)} className={ACTION}>
            Ouvrir la tâche
          </button>
        )}
      </div>
      {notice && (
        <p
          role={notice.kind === "error" ? "alert" : "status"}
          className={`rounded-xl px-3 py-2 text-sm font-medium ${
            notice.kind === "error" ? "bg-red-50 text-red-800" : "bg-[#DCFCE7] text-[#14532D]"
          }`}
        >
          {notice.text}
        </p>
      )}
      {view.type === "loading" && (
        <div
          role="status"
          className="flex flex-1 flex-col items-center justify-center gap-2 text-sm text-[#4B4A55]"
        >
          <p>{view.label}</p>
          {(view.progress !== undefined || view.indeterminate === true) && (
            <progress
              {...(view.progress !== undefined && { value: Math.round(view.progress * 100) })}
              max={100}
              aria-label="Avancement de la lecture"
              className="h-2 w-64 max-w-full"
            />
          )}
        </div>
      )}
      {view.type === "message" && (
        <Message view={view} onRetry={retry} onReveal={() => void showInFolder()} />
      )}
      {view.type === "content" &&
        (view.renderer === "download" ? (
          <DownloadCard
            title={deliverable.title}
            detail="Ce type de fichier n'a pas d'aperçu : téléchargez-le pour l'ouvrir sur votre ordinateur."
            busy={busy === "download"}
            onDownload={() => void download()}
          />
        ) : (
          load.status === "ready" && (
            <DeliverableContent
              file={load.file}
              path={deliverable.path}
              title={deliverable.title}
            />
          )
        ))}
    </section>
  );
}

/**
 * Aperçu plein écran des livrables : la liste à gauche (au clavier : flèches haut/bas, Début, Fin ;
 * Tab y entre sur le livrable ouvert), le rendu à droite. Sur mobile la liste passe au-dessus, en
 * rangée défilante. Le contenu est lu sur l'ordinateur, à la demande.
 */
export function DeliverablePreviewDialog({
  title,
  deliverables,
  selectedId,
  onSelect,
  onOpenTask,
  onClose,
}: {
  /** Titre de la fenêtre (le nom du livrable ouvert si absent). */
  title?: string;
  deliverables: readonly TaskDeliverable[];
  selectedId: string;
  onSelect: (id: string) => void;
  /** Ferme l'aperçu et montre la tâche d'origine ; absent : pas de bouton. */
  onOpenTask?: (taskId: string) => void;
  onClose: () => void;
}) {
  const selected = deliverables.find((d) => d.id === selectedId) ?? deliverables[0];
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  if (!selected) return null;
  const selectedIndex = deliverables.indexOf(selected);

  const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    const focused = items.current.findIndex((item) => item === document.activeElement);
    const target = listKeyTarget(
      event.key,
      focused === -1 ? selectedIndex : focused,
      deliverables.length,
    );
    if (target === null) return;
    event.preventDefault();
    items.current[target]?.focus();
  };

  return (
    <SubDialog
      title={title ?? selected.title}
      onClose={onClose}
      width="72rem"
      initialFocus="[data-autofocus]"
    >
      <div className="flex h-[min(72dvh,46rem)] min-h-0 flex-col gap-3 md:flex-row">
        {deliverables.length > 1 && (
          <nav aria-label="Livrables de la tâche" className="shrink-0 overflow-auto md:w-64">
            <ul
              onKeyDown={onKeyDown}
              className="flex gap-1.5 max-md:overflow-x-auto max-md:pb-1 md:flex-col"
            >
              {deliverables.map((d, index) => (
                <li key={d.id} className="max-md:shrink-0">
                  <button
                    type="button"
                    ref={(element) => {
                      items.current[index] = element;
                    }}
                    data-autofocus={d.id === selected.id ? "" : undefined}
                    aria-current={d.id === selected.id ? "true" : undefined}
                    tabIndex={d.id === selected.id ? 0 : -1}
                    onClick={() => onSelect(d.id)}
                    className={`flex min-h-11 w-full flex-col rounded-xl px-3 py-1.5 text-left text-sm ${FOCUS_RING} ${
                      d.id === selected.id
                        ? "bg-[#EEF2FF] font-bold text-[#312E81]"
                        : "bg-[#F5F3EF] text-[#1C1B22] hover:bg-zinc-200"
                    }`}
                  >
                    <span className="max-w-56 truncate">{d.title}</span>
                    <span className="text-xs font-medium text-[#4B4A55]">
                      {kindLabel(d.kind)} · {formatBytes(d.bytes)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </nav>
        )}
        <PreviewPane key={selected.id} deliverable={selected} onOpenTask={onOpenTask} />
      </div>
    </SubDialog>
  );
}
