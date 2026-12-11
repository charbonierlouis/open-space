"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { SubDialog } from "@/shared/ui/sub-dialog";
import type { ToolImportTarget } from "../application/import-installed-tools";
import { importAnnouncement } from "../application/tool-import-announcement";
import {
  IMPORT_TEXT,
  buildImportList,
  type ImportEntryView,
  type ImportGroupView,
} from "../application/tool-import-list";
import { importResultView, type ImportResultView } from "../application/tool-import-result";
import type { ToolRef } from "../domain/tool";
import type { ClaudeImportAccess } from "./claude-import-access";
import { useClaudeImport } from "./use-claude-import";

const secondary = `min-h-11 rounded-xl bg-[#EEF2FF] px-4 py-2 text-sm font-bold text-[#4338CA] hover:bg-[#E0E7FF] disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`;
const primary = `min-h-11 rounded-xl bg-[#4F46E5] px-4 py-2 text-sm font-bold text-white hover:bg-[#4338CA] disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`;
const quiet = `min-h-11 rounded-xl px-4 py-2 text-sm font-bold text-[#1C1B22] hover:bg-zinc-100 disabled:opacity-50 ${FOCUS_RING}`;

const UI_TEXT = {
  loading: "Recherche des connecteurs et plugins installés sur votre ordinateur…",
  unavailable:
    "Impossible de lire vos connecteurs et plugins : vérifiez que le bridge est lancé et relié.",
  retry: "Réessayer",
  cancel: "Annuler",
  close: "Fermer",
  importing: "Import en cours…",
  results: "Résultat de l'import",
  list: "Connecteurs et plugins trouvés",
} as const;

const importLabel = (count: number) =>
  count === 0 ? "Importer" : count === 1 ? "Importer 1 outil" : `Importer ${count} outils`;

function EntryRow({
  entry,
  disabled,
  onToggle,
  onKeepSecrets,
}: {
  entry: ImportEntryView;
  disabled: boolean;
  onToggle: () => void;
  onKeepSecrets: () => void;
}) {
  const uid = useId();
  const hint = `${uid}-hint`;
  const describedBy = [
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
      {entry.secrets && (
        <div className="flex flex-col gap-1 rounded-xl bg-[#F5F3EF] p-2 pl-9 text-xs">
          <p className="text-[#3F3E4A]">{entry.secrets.text}</p>
          {entry.secrets.otherText && <p className="text-[#3F3E4A]">{entry.secrets.otherText}</p>}
          {entry.secrets.offerKeep && (
            <label className="flex min-h-11 items-center gap-2 text-sm font-semibold">
              <input
                type="checkbox"
                checked={entry.secrets.keep}
                disabled={!entry.secrets.canKeep || disabled}
                onChange={onKeepSecrets}
                className={`size-5 accent-[#4F46E5] ${FOCUS_RING}`}
              />
              <span>
                {IMPORT_TEXT.keepSecrets}
                <span className="sr-only"> : {entry.name}</span>
              </span>
            </label>
          )}
        </div>
      )}
    </li>
  );
}

function Group({
  group,
  disabled,
  onToggle,
  onKeepSecrets,
}: {
  group: ImportGroupView;
  disabled: boolean;
  onToggle: (entryId: string) => void;
  onKeepSecrets: (entryId: string) => void;
}) {
  const uid = useId();
  return (
    <section aria-labelledby={`${uid}-title`} className="flex flex-col gap-2">
      <h3 id={`${uid}-title`} className="text-base font-bold">
        {group.label}
      </h3>
      {group.states.map((state) => (
        <p
          key={`${state.scope}-${state.text}`}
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
      {group.entries.length > 0 && (
        <ul className="flex flex-col gap-2">
          {group.entries.map((entry) => (
            <EntryRow
              key={entry.entryId}
              entry={entry}
              disabled={disabled}
              onToggle={() => onToggle(entry.entryId)}
              onKeepSecrets={() => onKeepSecrets(entry.entryId)}
            />
          ))}
        </ul>
      )}
    </section>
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

function Result({ view, onClose }: { view: ImportResultView; onClose: () => void }) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  return (
    <div className="flex flex-col gap-4">
      <h3 ref={title} tabIndex={-1} className="text-base font-bold outline-none">
        {UI_TEXT.results}
      </h3>
      <p className="text-sm font-semibold">{view.summary}</p>
      <ul className="flex flex-col gap-2">
        {view.rows.map((row) => (
          <li
            key={row.entryId}
            className={`rounded-2xl border p-3 text-sm ${
              row.status === "failed" ? "border-[#FCA5A5] bg-[#FEF2F2]" : "border-[#D4D4DE]"
            }`}
          >
            <p className="font-bold break-words">{row.name}</p>
            <p className={row.status === "failed" ? "font-semibold text-[#991B1B]" : ""}>
              {row.text}
            </p>
            {row.detail && <p className="text-[#3F3E4A]">{row.detail}</p>}
          </li>
        ))}
      </ul>
      {view.secretsPending && (
        <p className="text-sm text-[#3F3E4A]">
          En attente de la réponse de votre ordinateur pour les secrets…
        </p>
      )}
      {view.linkNotice && <p className="text-sm text-[#3F3E4A]">{view.linkNotice}</p>}
      <div>
        <button type="button" onClick={onClose} className={primary}>
          {UI_TEXT.close}
        </button>
      </div>
    </div>
  );
}

/**
 * « Importer depuis mon Claude » (#148) : le bouton (visible seulement si l'ordinateur est relié et
 * connaît la découverte) et la boîte de dialogue qui liste les connecteurs et plugins déjà installés,
 * avec des cases à cocher groupées par source. Aucune règle ici : le modèle de vue, le flux et le cas
 * d'usage sont dans `application`.
 */
export function ClaudeImportSection({
  access,
  existing,
  target,
  disabled = false,
}: {
  access: ClaudeImportAccess;
  existing: readonly ToolRef[];
  target: ToolImportTarget;
  disabled?: boolean;
}): ReactNode {
  const flow = useClaudeImport(access, existing, target);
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
      ? buildImportList({ report: state.report, existing, selection: state.selection })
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
              <p className="text-sm text-[#3F3E4A]">{UI_TEXT.loading}</p>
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
                <p className="text-sm text-[#3F3E4A]">{IMPORT_TEXT.intro}</p>
                {list.emptyText && <p className="text-sm font-semibold">{list.emptyText}</p>}
                {list.truncatedNotice && (
                  <p className="text-sm font-semibold text-[#78350F]">{list.truncatedNotice}</p>
                )}
                <div role="group" aria-label={UI_TEXT.list} className="flex flex-col gap-4">
                  {list.groups.map((group) => (
                    <Group
                      key={group.source}
                      group={group}
                      disabled={busy}
                      onToggle={flow.toggle}
                      onKeepSecrets={flow.keepSecrets}
                    />
                  ))}
                </div>
                <p className="text-sm text-[#3F3E4A]">{list.claudeAiNotice}</p>
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={!list.canImport || busy}
                    onClick={() => void flow.run()}
                    className={primary}
                  >
                    {busy ? UI_TEXT.importing : importLabel(list.selectedCount)}
                  </button>
                  <button type="button" onClick={close} disabled={busy} className={quiet}>
                    {UI_TEXT.cancel}
                  </button>
                </div>
              </>
            )}
            {state.phase === "done" && (
              <Result
                view={importResultView(state.outcome, state.reply, state.secretsIssue ?? null)}
                onClose={close}
              />
            )}
          </div>
        </SubDialog>
      )}
    </>
  );
}
