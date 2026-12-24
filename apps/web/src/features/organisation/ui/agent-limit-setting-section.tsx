"use client";

import { useId, useState } from "react";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import type { CompanyApiFailure } from "../application/company-api";
import type { Result } from "../domain/result";
import {
  AGENT_LIMIT_OPTIONS,
  AGENT_LIMIT_TEXT,
  agentLimitSavedMessage,
  computerLimitMessage,
  createLatestSaver,
  describeAgentLimitFailure,
} from "./agent-limit-view";

/**
 * Section « Entreprise » de la fenêtre Réglages (#411) : combien d'agents travaillent en même temps.
 * Le choix est enregistré aussitôt ; en cas d'échec, `value` (la valeur enregistrée) réapparaît.
 */
export function AgentLimitSettingSection({
  value,
  computerCapacity,
  onSave,
}: {
  value: number;
  /** Capacité de l'ordinateur relié ; `null` si aucun ne l'est. */
  computerCapacity: number | null;
  onSave: (limit: number) => Promise<Result<unknown, CompanyApiFailure>>;
}) {
  const uid = useId();
  const [save] = useState(createLatestSaver);
  // Valeur choisie, montrée tant que son enregistrement n'est pas terminé.
  const [draft, setDraft] = useState<number | null>(null);
  const [saved, setSaved] = useState<number | null>(null);
  const [failure, setFailure] = useState<CompanyApiFailure | null>(null);

  const choose = (limit: number) => {
    setDraft(limit);
    setSaved(null);
    setFailure(null);
    void save(limit, onSave, (last, result) => {
      setDraft(null);
      if (result.ok) setSaved(last);
      else setFailure(result.error);
    });
  };

  return (
    <section aria-labelledby={`${uid}-title`} className="mt-6 text-left">
      <h3 id={`${uid}-title`} className="text-lg font-bold">
        {AGENT_LIMIT_TEXT.section}
      </h3>
      <div className="mt-3 flex min-h-11 items-center justify-between gap-4">
        <div className="min-w-0">
          <label htmlFor={`${uid}-limit`} className="text-sm font-semibold">
            {AGENT_LIMIT_TEXT.label}
          </label>
          <p id={`${uid}-help`} className="text-sm text-muted">
            {AGENT_LIMIT_TEXT.help}
          </p>
        </div>
        <select
          id={`${uid}-limit`}
          value={draft ?? value}
          aria-describedby={`${uid}-help ${uid}-computer`}
          onChange={(event) => choose(Number(event.target.value))}
          className={`min-h-11 shrink-0 rounded-xl border border-line-strong bg-night px-3 py-2 text-sm ${FOCUS_RING}`}
        >
          {AGENT_LIMIT_OPTIONS.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      </div>
      <p
        id={`${uid}-computer`}
        aria-live="polite"
        className="mt-1 text-sm font-medium text-warning"
      >
        {computerLimitMessage(draft ?? value, computerCapacity) ?? ""}
      </p>
      {/* Région présente dès le rendu : le résultat de l'enregistrement est annoncé. */}
      <p role="status" className="mt-1 text-sm text-muted">
        {draft !== null
          ? AGENT_LIMIT_TEXT.saving
          : saved !== null
            ? agentLimitSavedMessage(saved)
            : ""}
      </p>
      {failure && (
        <p role="alert" className="mt-1 text-sm font-medium text-danger">
          {describeAgentLimitFailure(failure, value)}
        </p>
      )}
    </section>
  );
}
