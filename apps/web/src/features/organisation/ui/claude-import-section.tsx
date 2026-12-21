"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { SubDialog } from "@/shared/ui/sub-dialog";
import type { ToolImportTarget } from "../application/import-installed-tools";
import { confirmAddition, importAnnouncement } from "../application/tool-import-announcement";
import {
  IMPORT_TEXT,
  buildImportList,
  type ImportEntryView,
} from "../application/tool-import-list";
import type { ClaudeDesktopGroupView } from "../application/claude-desktop-import-list";
import { importResultView, type ImportResultView } from "../application/tool-import-result";
import type { ToolRef } from "../domain/tool";
import type { ClaudeDesktopImportAccess, ClaudeImportAccess } from "./claude-import-access";
import { useClaudeImport } from "./use-claude-import";

const secondary = `min-h-11 rounded-xl bg-[#EEF2FF] px-4 py-2 text-sm font-bold text-[#4338CA] hover:bg-[#E0E7FF] disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`;
const primary = `min-h-11 rounded-xl bg-[#4F46E5] px-4 py-2 text-sm font-bold text-white hover:bg-[#4338CA] disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`;
const quiet = `min-h-11 rounded-xl px-4 py-2 text-sm font-bold text-[#1C1B22] hover:bg-zinc-100 disabled:opacity-50 ${FOCUS_RING}`;

const UI_TEXT = {
  loading: "Recherche des plugins installés sur votre ordinateur…",
  loadingWithDesktop: "Recherche des plugins et des connecteurs sur votre ordinateur…",
  unavailable: "Impossible de lire vos plugins : vérifiez que le bridge est lancé et relié.",
  retry: "Réessayer",
  cancel: "Annuler",
  close: "Fermer",
  importing: "Import en cours…",
  results: "Résultat de l'import",
  retrySearch: "Relancer la recherche",
} as const;

const importLabel = (count: number, mixed: boolean) => {
  const unit = mixed ? ["élément", "éléments"] : ["outil", "outils"];
  return count === 0
    ? "Importer"
    : count === 1
      ? `Importer 1 ${unit[0]}`
      : `Importer ${count} ${unit[1]}`;
};

function EntryRow({
  entry,
  disabled,
  onToggle,
}: {
  entry: ImportEntryView;
  disabled: boolean;
  onToggle: () => void;
}) {
  const uid = useId();
  const hint = `${uid}-hint`;
  const describedBy = [
    entry.originalName || entry.secretsNote ? `${uid}-source` : null,
    entry.detail ? `${uid}-detail` : null,
    entry.disabledReason || entry.notes.length > 0 || entry.warnings.length > 0 ? hint : null,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <li className="flex flex-col gap-2 rounded-2xl border border-[#D4D4DE] bg-white p-3">
      <div className="flex items-start gap-3">
        <input
          id={`${uid}-check`}
          type="checkbox"
          checked={entry.checked}
          disabled={entry.disabled || disabled}
          onChange={onToggle}
          aria-describedby={describedBy || undefined}
          className={`mt-1 size-6 shrink-0 accent-[#4F46E5] ${FOCUS_RING}`}
        />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <label htmlFor={`${uid}-check`} className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-sm font-bold break-words">{entry.name}</span>
            <span className="text-xs font-semibold text-[#4338CA]">{entry.kindLabel}</span>
          </label>
          {(entry.originalName || entry.secretsNote) && (
            <div id={`${uid}-source`} className="flex flex-col gap-0.5 text-xs text-[#3F3E4A]">
              {entry.originalName && (
                <p className="break-words">Nom dans Claude Desktop : {entry.originalName}</p>
              )}
              {entry.secretsNote && <p>{entry.secretsNote}</p>}
            </div>
          )}
          {entry.detail && (
            <p id={`${uid}-detail`} className="text-xs break-all text-[#3F3E4A]">
              {entry.detail}
            </p>
          )}
          <div id={hint} className="flex flex-col gap-0.5 text-xs">
            {entry.disabledReason && (
              <p className="font-semibold text-[#991B1B]">Non cochable : {entry.disabledReason}</p>
            )}
            {entry.notes
              .filter((note) => note !== entry.disabledReason)
              .map((note) => (
                <p key={note} className="text-[#3F3E4A]">
                  {note}
                </p>
              ))}
            {entry.warnings.map((warning) => (
              <p key={warning} className="font-semibold text-[#78350F]">
                {warning}
              </p>
            ))}
          </div>
        </div>
      </div>
    </li>
  );
}

type GroupStates = readonly {
  readonly scope?: string | null;
  readonly text: string;
  readonly severity: "info" | "warning";
}[];

/** Un groupe de la liste : `fieldset` nommé par sa `legend`, ses états de source et ses entrées. */
function Group({
  label,
  mention,
  states,
  notice,
  entries,
  disabled,
  onToggle,
}: {
  label: string;
  mention?: string;
  states: GroupStates;
  notice?: string | null;
  entries: readonly ImportEntryView[];
  disabled: boolean;
  onToggle: (entryId: string) => void;
}) {
  return (
    <fieldset className="flex min-w-0 flex-col gap-2 border-0 p-0">
      <legend className="mb-2 text-base font-bold">{label}</legend>
      {mention && <p className="text-sm text-[#3F3E4A]">{mention}</p>}
      {states.map((state) => (
        <p
          key={`${state.scope ?? ""}-${state.text}`}
          className={
            state.severity === "info"
              ? "text-sm text-[#5B5A66]"
              : "text-sm font-medium text-[#78350F]"
          }
        >
          {state.scope ? `${state.scope} : ` : ""}
          {state.text}
        </p>
      ))}
      {notice && <p className="text-sm font-semibold text-[#78350F]">{notice}</p>}
      {entries.length > 0 && (
        <ul className="flex flex-col gap-2">
          {entries.map((entry) => (
            <EntryRow
              key={entry.entryId}
              entry={entry}
              disabled={disabled}
              onToggle={() => onToggle(entry.entryId)}
            />
          ))}
        </ul>
      )}
    </fieldset>
  );
}

function ClaudeDesktopGroup({
  group,
  disabled,
  onToggle,
}: {
  group: ClaudeDesktopGroupView;
  disabled: boolean;
  onToggle: (entryId: string) => void;
}) {
  return (
    <Group
      label={group.label}
      mention={group.mention}
      states={group.states}
      notice={group.truncatedNotice}
      entries={group.entries}
      disabled={disabled}
      onToggle={onToggle}
    />
  );
}

/**
 * Région vocale permanente : une région `role="status"` insérée avec son texte n'est pas annoncée.
 * Elle est donc montée vide, puis son texte est posé juste après le montage, et suit les phases.
 */
function Announcer({ text }: { text: string }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setReady(true), 0);
    return () => clearTimeout(timer);
  }, []);
  return (
    <p role="status" className="sr-only">
      {ready ? text : ""}
    </p>
  );
}

function Result({
  view,
  onClose,
  onRetry,
}: {
  view: ImportResultView;
  onClose: () => void;
  onRetry: () => void;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  return (
    <div className="flex flex-col gap-4">
      <h3 ref={title} tabIndex={-1} className="text-base font-bold outline-none">
        {UI_TEXT.results}
      </h3>
      <p className="text-sm font-semibold">{view.summary}</p>
      <ul className="flex flex-col gap-2">
        {view.rows.map((row, index) => (
          <li
            key={`${index}:${row.entryId}`}
            className={`rounded-2xl border p-3 text-sm ${
              row.status === "failed" ? "border-[#FCA5A5] bg-[#FEF2F2]" : "border-[#D4D4DE]"
            }`}
          >
            <p className="font-bold break-words">{row.name}</p>
            <p className={row.status === "failed" ? "font-semibold text-[#991B1B]" : ""}>
              {row.text}
            </p>
          </li>
        ))}
      </ul>
      {view.linkNotice && <p className="text-sm text-[#3F3E4A]">{view.linkNotice}</p>}
      <div className="flex flex-wrap gap-2">
        {view.retryable && (
          <button type="button" onClick={onRetry} className={secondary}>
            {UI_TEXT.retrySearch}
          </button>
        )}
        <button type="button" onClick={onClose} className={primary}>
          {UI_TEXT.close}
        </button>
      </div>
    </div>
  );
}

/**
 * « Importer depuis Claude » (#148, #290, #359) : le bouton (visible seulement si l'ordinateur est
 * relié et connaît la découverte) et la boîte de dialogue qui liste les plugins déjà installés dans
 * Claude Code et, avec `claudeDesktopAccess` (fenêtre Outils, bridge en v29), les connecteurs de Claude
 * Desktop, avec des cases à cocher. Aucune règle ici : le modèle de vue, le flux et le cas
 * d'usage sont dans `application`.
 */
export function ClaudeImportSection({
  access,
  existing,
  target,
  disabled = false,
  claudeDesktopAccess,
}: {
  access: ClaudeImportAccess;
  /** Claude Desktop (#359) : absent (création de l'entreprise) ou indisponible, aucun groupe. */
  claudeDesktopAccess?: ClaudeDesktopImportAccess;
  existing: readonly ToolRef[];
  target: ToolImportTarget;
  disabled?: boolean;
}): ReactNode {
  const flow = useClaudeImport(access, existing, target, claudeDesktopAccess);
  const button = useRef<HTMLButtonElement>(null);
  const home = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const { state } = flow;
  const open = state.phase !== "idle";
  const busy = state.phase === "importing";

  const close = () => {
    flow.close();
    // La boîte disparaît : le focus revient au bouton qui l'avait ouverte, ou, s'il n'est plus là
    // (import devenu indisponible), à son conteneur : le focus n'est jamais perdu sur la page.
    queueMicrotask(() => (button.current ?? home.current)?.focus());
  };

  // Un contrôle qui disparaît (« Réessayer » au passage en recherche) ne laisse pas le focus à la
  // page : il se pose sur le contenu de la boîte, point d'ancrage stable.
  const phase = state.phase;
  useEffect(() => {
    const root = content.current;
    if (!root) return;
    const active = document.activeElement;
    if (!active || active === document.body || !root.contains(active)) root.focus();
  }, [phase]);

  const list =
    state.phase === "ready" || state.phase === "importing"
      ? buildImportList({
          report: state.report,
          existing,
          selection: state.selection,
          desktop: state.desktop,
          claudeDesktopSelection: state.claudeDesktopSelection,
          connectorNames: state.connectorNames,
        })
      : null;

  return (
    <>
      <div ref={home} tabIndex={-1} className="outline-none">
        {access.available && (
          <button
            ref={button}
            type="button"
            disabled={disabled || open}
            onClick={flow.open}
            className={secondary}
          >
            {IMPORT_TEXT.button}
          </button>
        )}
      </div>
      {open && (
        <SubDialog title={IMPORT_TEXT.title} onClose={close} closeBlocked={busy} width="44rem">
          <div ref={content} tabIndex={-1} className="flex flex-col gap-4 pb-1 outline-none">
            <Announcer text={importAnnouncement(state)} />
            {state.phase === "loading" && (
              <p className="text-sm text-[#3F3E4A]">
                {state.desktop ? UI_TEXT.loadingWithDesktop : UI_TEXT.loading}
              </p>
            )}
            {state.phase === "unavailable" && (
              <div role="alert" className="flex flex-col items-start gap-3 text-sm">
                <p className="font-semibold text-[#991B1B]">{UI_TEXT.unavailable}</p>
                <div className="flex flex-wrap gap-2">
                  {access.available && (
                    <button type="button" onClick={flow.open} className={secondary}>
                      {UI_TEXT.retry}
                    </button>
                  )}
                  <button type="button" onClick={close} className={quiet}>
                    {UI_TEXT.close}
                  </button>
                </div>
              </div>
            )}
            {list && (
              <>
                <p className="text-sm font-semibold">{list.subtitle}</p>
                <p className="text-sm text-[#3F3E4A]">{IMPORT_TEXT.intro}</p>
                {list.emptyText && <p className="text-sm font-semibold">{list.emptyText}</p>}
                {list.truncatedNotice && (
                  <p className="text-sm font-semibold text-[#78350F]">{list.truncatedNotice}</p>
                )}
                <div className="flex flex-col gap-4">
                  {list.groups.map((group) => (
                    <Group
                      key={group.source}
                      label={group.label}
                      states={group.states}
                      entries={group.entries}
                      disabled={busy}
                      onToggle={flow.toggle}
                    />
                  ))}
                  {list.desktop && (
                    <ClaudeDesktopGroup
                      group={list.desktop}
                      disabled={busy || list.desktop.pending}
                      onToggle={flow.toggleClaudeDesktop}
                    />
                  )}
                </div>
                {state.phase === "importing" && state.waiting && (
                  <p className="text-sm font-semibold text-[#4338CA]">
                    {confirmAddition(state.waiting)}
                  </p>
                )}
                <p className="text-sm text-[#3F3E4A]">{list.claudeAiNotice}</p>
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={!list.canImport || busy}
                    onClick={() => void flow.run()}
                    className={primary}
                  >
                    {busy
                      ? UI_TEXT.importing
                      : importLabel(list.selectedCount, list.desktop !== null)}
                  </button>
                  <button type="button" onClick={close} disabled={busy} className={quiet}>
                    {UI_TEXT.cancel}
                  </button>
                </div>
              </>
            )}
            {state.phase === "done" && (
              <Result
                view={importResultView(state.outcome, state.desktop)}
                onClose={close}
                onRetry={flow.open}
              />
            )}
          </div>
        </SubDialog>
      )}
    </>
  );
}
