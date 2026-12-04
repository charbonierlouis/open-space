"use client";

import { useId, useRef, useState } from "react";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import type { Agent } from "../domain/agent";
import { resolveToolIds } from "../domain/tool-access";
import { describeToolsFailure } from "./company-tools-view";
import { useOrganisation } from "./organisation-provider";
import { ToolAccessField } from "./tool-access-field";
import { effectiveToolsView, sameToolAccess, submittableAccess } from "./tool-access-view";
import { ToolBadge } from "./tool-switch";
import { useCompanyTools } from "./use-company-tools";

/**
 * Fiche de l'agent : ses outils effectifs (entreprise ∩ bureau ∩ agent) avec, pour chaque niveau qui les
 * limite, un lien vers son réglage ; et « Outils de X » : sa sélection, parmi ceux du bureau. Enregistre
 * séparément du reste de la fiche (autre appel de l'API).
 */
export function AgentToolsSection({
  agent,
  onOpenOffices,
}: {
  agent: Agent;
  /** Ouvre « Mes bureaux », où se règlent les outils du bureau. */
  onOpenOffices?: () => void;
}) {
  const uid = useId();
  const { offices, reload } = useOrganisation();
  const { state, api, retry } = useCompanyTools();
  const [draft, setDraft] = useState(agent.toolAccess);
  const [base, setBase] = useState(agent.toolAccess);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const editor = useRef<HTMLDivElement>(null);

  // Accès relu (enregistrement, autre onglet) : la saisie en cours le suit (ajustement pendant le rendu).
  if (!sameToolAccess(base, agent.toolAccess)) {
    setBase(agent.toolAccess);
    setDraft(agent.toolAccess);
  }

  const heading = (
    <h3 id={`${uid}-title`} className="text-lg font-bold">
      Outils de {agent.name}
    </h3>
  );
  if (state.status === "loading") {
    return (
      <section
        aria-labelledby={`${uid}-title`}
        className="flex flex-col gap-2 border-t border-[#E4E4EB] pt-4"
      >
        {heading}
        <p role="status" className="text-sm text-[#5B5A66]">
          Chargement des outils…
        </p>
      </section>
    );
  }
  if (state.status === "unavailable") {
    return (
      <section
        aria-labelledby={`${uid}-title`}
        className="flex flex-col items-start gap-2 border-t border-[#E4E4EB] pt-4"
      >
        {heading}
        <p role="alert" className="text-sm font-medium text-amber-800">
          Les outils ne sont pas disponibles pour le moment.
        </p>
        <button
          type="button"
          onClick={retry}
          className={`min-h-11 rounded-xl px-3 text-sm font-bold text-[#4338CA] underline ${FOCUS_RING}`}
        >
          Réessayer
        </button>
      </section>
    );
  }

  const office = offices.find((candidate) => candidate.id === agent.officeId) ?? null;
  const companyIds = state.tools.map((tool) => tool.id);
  const offeredIds = office ? resolveToolIds(office.toolAccess, companyIds) : companyIds;
  const effective = effectiveToolsView({ companyTools: state.tools, office, agent });
  const toSend = submittableAccess(draft, offeredIds);
  const changed = !sameToolAccess(agent.toolAccess, toSend);

  const save = async () => {
    if (pending || !changed) return;
    setPending(true);
    setMessage(null);
    const result = await api.setAgentAccess(agent.id, toSend);
    setPending(false);
    if (!result.ok) {
      setMessage({ ok: false, text: describeToolsFailure(result.error) });
      return;
    }
    setMessage({ ok: true, text: "Outils enregistrés." });
    reload();
  };

  return (
    <section
      aria-labelledby={`${uid}-title`}
      className="flex flex-col gap-4 border-t border-[#E4E4EB] pt-4"
    >
      {heading}
      <div className="flex flex-col gap-2">
        <p className="text-sm font-bold">Outils effectifs : {effective.summary}</p>
        {effective.rows.length > 0 && (
          <ul aria-label={`Outils effectifs de ${agent.name}`} className="flex flex-wrap gap-2">
            {effective.rows.map((row) => (
              <li
                key={row.id}
                className="flex items-center gap-2 rounded-full border border-[#D4D4DE] bg-white py-1 pr-3 pl-1"
              >
                <ToolBadge initial={row.initial} />
                <span className="text-sm font-semibold">{row.name}</span>
                <span className="text-xs text-[#5B5A66]">{row.kindLabel}</span>
              </li>
            ))}
          </ul>
        )}
        {effective.limits.map((limit) => (
          <p key={limit.level} className="text-sm text-[#3F3E4A]">
            {limit.text}{" "}
            <button
              type="button"
              onClick={() => {
                if (limit.level === "office") onOpenOffices?.();
                else editor.current?.querySelector<HTMLElement>('[role="switch"]')?.focus();
              }}
              disabled={limit.level === "office" && !onOpenOffices}
              className={`min-h-11 rounded-xl px-1 text-sm font-bold text-[#4338CA] underline disabled:no-underline disabled:opacity-60 ${FOCUS_RING}`}
            >
              {limit.linkLabel}
            </button>
          </p>
        ))}
      </div>
      {agent.kind === "hired" && (
        <div ref={editor} className="flex flex-col gap-3">
          <ToolAccessField
            level="agent"
            subjectName={agent.name}
            parent={office ? "office" : "company"}
            companyTools={state.tools}
            offeredIds={offeredIds}
            access={draft}
            onChange={(access) => {
              setDraft(access);
              setMessage(null);
            }}
            disabled={pending}
          />
          <p
            role={message?.ok === false ? "alert" : "status"}
            className={
              message
                ? message.ok
                  ? "text-sm font-medium text-[#065F46]"
                  : "text-sm font-medium text-red-700"
                : "sr-only"
            }
          >
            {message?.text}
          </p>
          <button
            type="button"
            disabled={pending || !changed}
            onClick={() => void save()}
            className={`min-h-11 rounded-xl bg-[#4F46E5] px-4 py-2 text-sm font-bold text-white hover:bg-[#4338CA] disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`}
          >
            {pending ? "Enregistrement…" : "Enregistrer les outils"}
          </button>
        </div>
      )}
    </section>
  );
}
