"use client";

import { useId, useRef, useState } from "react";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { PlusIcon } from "@/shared/ui/icons";
import type { ConnectorSearchApi } from "../application/connector-search-api";
import { ClaudeConnectorFormPanel } from "./claude-connector-form-panel";
import type { ClaudeConnectorsAccess } from "./claude-connectors-access";
import {
  CONNECTORS_TEXT,
  claudeConnectorsView,
  connectorNoticeView,
  type ConnectorRowView,
  type ConnectorTone,
} from "./claude-connectors-view";
import { quiet, secondary } from "./tool-form-parts";
import { ToolBadge } from "./tool-switch";
import { useClaudeConnectors } from "./use-claude-connectors";

/** Couleur de l'état selon son ton (contraste AA sur fond blanc). */
const TONES: Record<ConnectorTone, string> = {
  ok: "text-[#065F46]",
  warning: "text-[#78350F]",
  error: "text-[#B91C1C]",
  neutral: "text-[#5B5A66]",
};

function NoticeLine({
  text,
  tone,
  onClose,
}: {
  text: string;
  tone: "ok" | "error";
  onClose: () => void;
}) {
  return (
    <div className="flex flex-wrap items-start gap-2">
      <p
        className={`flex-1 text-sm font-medium ${tone === "error" ? "text-red-700" : "text-[#065F46]"}`}
      >
        {text}
      </p>
      <button type="button" onClick={onClose} className={quiet}>
        Fermer le message
      </button>
    </div>
  );
}

function Row({
  row,
  working,
  onLogin,
  onRemove,
  onAutoAllow,
}: {
  row: ConnectorRowView;
  working: boolean;
  onLogin: () => void;
  onRemove: () => void;
  onAutoAllow: (trusted: boolean) => void;
}) {
  const uid = useId();
  return (
    <li
      aria-busy={working || undefined}
      className="flex flex-col gap-2 rounded-2xl border border-[#D4D4DE] bg-white p-2"
    >
      <div className="flex flex-wrap items-center gap-3">
        <ToolBadge initial={row.initial} />
        <div className="min-w-40 flex-1">
          <p id={`${uid}-name`} className="text-sm font-bold break-words">
            {row.name}
          </p>
          <p className="text-xs text-[#5B5A66]">{row.scopeLabel}</p>
          {row.detail && <p className="font-mono text-xs break-all text-[#5B5A66]">{row.detail}</p>}
          <p id={`${uid}-status`} className={`text-xs font-semibold ${TONES[row.tone]}`}>
            {row.statusLabel}
          </p>
          {row.awaitingConsent && (
            <p role="status" className="text-xs font-semibold text-[#78350F]">
              {CONNECTORS_TEXT.awaitingConsent}
            </p>
          )}
          {row.note && <p className="text-xs text-[#5B5A66]">{row.note}</p>}
        </div>
        {row.login && (
          <button
            type="button"
            aria-label={row.login.accessibleLabel}
            aria-describedby={`${uid}-status`}
            aria-disabled={row.login.disabled || undefined}
            onClick={() => {
              if (!row.login?.disabled) onLogin();
            }}
            className={`${secondary} shrink-0 aria-disabled:cursor-not-allowed aria-disabled:opacity-50`}
          >
            {row.login.label}
          </button>
        )}
        {row.remove && (
          <button
            type="button"
            aria-label={row.remove.accessibleLabel}
            aria-disabled={row.remove.disabled || undefined}
            onClick={() => {
              if (!row.remove?.disabled) onRemove();
            }}
            className={`${quiet} shrink-0 aria-disabled:cursor-not-allowed aria-disabled:opacity-50`}
          >
            {row.remove.label}
          </button>
        )}
      </div>
      {row.autoAllow && (
        <div className="flex flex-col gap-1 border-t border-[#E4E1DA] pt-2">
          <button
            type="button"
            role="switch"
            aria-checked={row.autoAllow.checked}
            aria-label={row.autoAllow.accessibleLabel}
            aria-describedby={`${uid}-auto-warning${row.autoAllow.reason ? ` ${uid}-auto-reason` : ""}`}
            aria-disabled={row.autoAllow.disabled || undefined}
            onClick={() => {
              if (row.autoAllow && !row.autoAllow.disabled) onAutoAllow(!row.autoAllow.checked);
            }}
            className={`flex min-h-11 items-center gap-3 rounded-2xl px-1 text-left text-sm font-semibold aria-disabled:cursor-not-allowed aria-disabled:opacity-60 ${FOCUS_RING}`}
          >
            <span
              aria-hidden="true"
              className={`flex h-6 w-11 shrink-0 items-center rounded-full border-2 px-0.5 ${row.autoAllow.checked ? "justify-end border-[#4338CA] bg-[#4338CA]" : "justify-start border-[#5B5A66] bg-white"}`}
            >
              <span
                className={`size-4 rounded-full ${row.autoAllow.checked ? "bg-white" : "bg-[#5B5A66]"}`}
              />
            </span>
            <span>{row.autoAllow.label}</span>
            <span className="text-xs font-bold text-[#3F3E4A]">{row.autoAllow.stateLabel}</span>
          </button>
          <p id={`${uid}-auto-warning`} className="text-xs text-[#5B5A66]">
            {row.autoAllow.warning}
          </p>
          {row.autoAllow.reason && (
            <p id={`${uid}-auto-reason`} className="text-xs font-semibold text-[#3F3E4A]">
              {row.autoAllow.reason}
            </p>
          )}
        </div>
      )}
    </li>
  );
}

/**
 * Connecteurs de Claude Code (#290) : nom, portée et état de chacun, tels que le bridge les lit sur
 * l'ordinateur. « Se connecter » ouvre un terminal local ; « Retirer » (portée utilisateur) et
 * « Ajouter un connecteur » demandent l'accord sur l'ordinateur ; claude.ai et la configuration
 * d'organisation sont en lecture seule. Ordinateur non relié : une invitation à le relier, rien d'envoyé.
 */
export function ClaudeConnectorsSection({
  access,
  search,
}: {
  access: ClaudeConnectorsAccess;
  /** Recherche dans le registre officiel MCP (#195) : préremplit le formulaire d'ajout. */
  search?: ConnectorSearchApi;
}) {
  const uid = useId();
  const connectors = useClaudeConnectors(access);
  const { state } = connectors;
  const view = claudeConnectorsView(state, access);
  const notice = state.notice === null ? null : connectorNoticeView(state.notice);
  const [adding, setAdding] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const linked = view.kind !== "not_linked";

  const closeForm = () => {
    setAdding(false);
    queueMicrotask(() => addButton.current?.focus());
  };

  return (
    <section aria-labelledby={`${uid}-title`} className="flex flex-col gap-3">
      <h3 id={`${uid}-title`} ref={heading} tabIndex={-1} className="text-lg font-bold">
        {CONNECTORS_TEXT.heading}
      </h3>
      <p className="text-sm text-[#3F3E4A]">{CONNECTORS_TEXT.intro}</p>

      {/* Deux régions toujours présentes (une région dont le rôle change n'est pas annoncée). */}
      <div role="status" className={notice?.tone === "ok" ? "" : "sr-only"}>
        {notice?.tone === "ok" && (
          <NoticeLine text={notice.text} tone="ok" onClose={connectors.dismissNotice} />
        )}
      </div>
      <div role="alert" className={notice?.tone === "error" ? "" : "sr-only"}>
        {notice?.tone === "error" && (
          <NoticeLine text={notice.text} tone="error" onClose={connectors.dismissNotice} />
        )}
      </div>

      {view.kind === "not_linked" && <p className="text-sm text-[#5B5A66]">{view.message}</p>}
      {view.kind === "loading" && (
        <p role="status" className="text-sm text-[#5B5A66]">
          Lecture des connecteurs de Claude Code…
        </p>
      )}
      {view.kind === "unavailable" && (
        <p role="status" className="text-sm font-medium text-[#78350F]">
          {view.message}
        </p>
      )}
      {view.kind === "ready" && (
        <>
          {view.empty && <p className="text-sm text-[#5B5A66]">{view.empty}</p>}
          {view.rows.length > 0 && (
            <ul aria-label="Connecteurs de Claude Code" className="flex flex-col gap-2">
              {view.rows.map((row) => (
                <Row
                  key={row.name}
                  row={row}
                  working={state.working.includes(row.name) || row.name in state.trusting}
                  onLogin={() => connectors.login(row.name)}
                  onAutoAllow={(trusted) => void connectors.setAutoAllowed(row.name, trusted)}
                  onRemove={() =>
                    void connectors.remove(row.name).then((done) => {
                      if (done) queueMicrotask(() => heading.current?.focus());
                    })
                  }
                />
              ))}
            </ul>
          )}
          {view.truncatedNote && <p className="text-sm text-[#5B5A66]">{view.truncatedNote}</p>}
        </>
      )}

      {linked && adding && (
        <ClaudeConnectorFormPanel
          search={search}
          adding={state.adding}
          onAdd={async (draft) => {
            const done = await connectors.add(draft);
            if (done) closeForm();
            return done;
          }}
          onCancel={closeForm}
        />
      )}
      {linked && !adding && (
        <div className="flex flex-wrap gap-2">
          <button
            ref={addButton}
            type="button"
            onClick={() => setAdding(true)}
            className={`${secondary} flex items-center gap-2`}
          >
            <PlusIcon className="size-4" />
            Ajouter un connecteur
          </button>
          <button
            type="button"
            disabled={state.refreshing}
            aria-busy={state.refreshing || undefined}
            onClick={connectors.refresh}
            className={quiet}
          >
            {state.refreshing ? "Actualisation…" : "Actualiser"}
          </button>
        </div>
      )}
    </section>
  );
}
