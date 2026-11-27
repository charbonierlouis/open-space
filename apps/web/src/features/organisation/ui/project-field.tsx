"use client";

import { useState } from "react";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import type { ProjectCatalogue } from "../application/project-catalogue";
import {
  PROJECT_TEXT,
  chooseProject,
  projectChoiceView,
  reconcileOther,
} from "./project-choice-view";
import { useProjectList } from "./use-project-list";

const control =
  "min-h-11 w-full rounded-xl border border-[#D4D4DE] bg-white px-3 py-2 text-sm text-[#1C1B22] aria-[invalid=true]:border-red-600 " +
  FOCUS_RING;

/** Identifiants des deux contrôles : le champ de saisie garde celui que le formulaire met au point. */
export const projectFieldIds = (uid: string) => ({
  input: `${uid}-workingDirectory`,
  select: `${uid}-project-select`,
});

/**
 * Champ « Projet » : la liste des projets de l'ordinateur d'abord (liste native, accessible au
 * clavier), avec « Actualiser » ; la saisie libre reste possible (« Autre… », liste vide ou
 * indisponible). Les règles sont dans `project-choice-view`.
 */
export function ProjectField({
  uid,
  value,
  onChange,
  error,
  catalogue,
  linked = false,
}: {
  uid: string;
  value: string;
  onChange: (value: string) => void;
  error: string | undefined;
  catalogue: ProjectCatalogue | null;
  /** L'ordinateur est relié (la liste indisponible est alors redemandée au retour de la liaison). */
  linked?: boolean;
}) {
  const { list, refresh } = useProjectList(catalogue, linked);
  const [other, setOther] = useState(false);
  // Dernière valeur émise ou constatée : une remise à zéro venue du formulaire referme « Autre… ».
  const [known, setKnown] = useState(value);
  if (value !== known) {
    const next = reconcileOther({ other, known, value });
    setKnown(next.known);
    setOther(next.other);
  }
  // Toute valeur émise par le champ est connue de lui : seule une valeur venue d'ailleurs le réinitialise.
  const emit = (next: string) => {
    setKnown(next);
    onChange(next);
  };
  const ids = projectFieldIds(uid);
  const view = projectChoiceView(list, value, other);
  const describedBy = [
    `${ids.input}-help`,
    error ? `${ids.input}-err` : null,
    `${uid}-project-status`,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-3">
        <label htmlFor={view.select ? ids.select : ids.input} className="text-sm font-bold">
          {PROJECT_TEXT.label}
        </label>
        {catalogue && (
          <button
            type="button"
            onClick={refresh}
            disabled={!view.canRefresh}
            aria-label="Actualiser la liste des projets"
            className={`min-h-11 rounded-xl px-3 text-sm font-bold text-[#4338CA] hover:bg-[#EEF2FF] disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`}
          >
            {PROJECT_TEXT.refresh}
          </button>
        )}
      </div>
      {view.select && (
        <select
          id={ids.select}
          value={view.select.value}
          onChange={(event) => {
            const choice = chooseProject(
              event.target.value,
              list.status === "listed" ? list.names : [],
            );
            setOther(choice.other);
            if (choice.workingDirectory !== null) emit(choice.workingDirectory);
          }}
          required
          aria-invalid={error !== undefined && !view.showInput}
          aria-describedby={describedBy}
          className={control}
        >
          {view.select.options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      )}
      {view.showInput && (
        <input
          id={ids.input}
          type="text"
          required
          autoComplete="off"
          spellCheck={false}
          placeholder="mon-projet"
          aria-label={view.select ? PROJECT_TEXT.freeLabel : undefined}
          value={value}
          onChange={(event) => emit(event.target.value)}
          aria-invalid={error !== undefined}
          aria-describedby={describedBy}
          className={`${control} font-mono ${view.select ? "mt-2" : ""}`}
        />
      )}
      <p
        id={`${uid}-project-status`}
        role="status"
        className={
          view.message
            ? `mt-1 text-sm ${view.message.tone === "warning" ? "text-amber-800" : "text-[#5B5A66]"}`
            : "sr-only"
        }
      >
        {view.message?.text}
      </p>
      <p id={`${ids.input}-help`} className="mt-1 text-xs text-[#5B5A66]">
        {PROJECT_TEXT.freeHelp}
      </p>
      <p
        id={`${ids.input}-err`}
        role="alert"
        className={error ? "mt-1 text-sm text-red-700" : "sr-only"}
      >
        {error}
      </p>
    </div>
  );
}
