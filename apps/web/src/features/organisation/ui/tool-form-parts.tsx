import { BUTTON } from "@/shared/ui/button";
import { FIELD } from "@/shared/ui/surface";
import type { ReactNode } from "react";
import type { ToolDraft, ToolRef } from "../domain/tool";
import type { ToolFailureView } from "./company-tools-view";

// Éléments communs des formulaires d'ajout d'un connecteur ou d'un plugin (#118, #194).

/** Écrit l'outil (API, ou liste locale de la création) ; rend le refus (message, champ visé), `null` si c'est fait. */
export type AddTool = (draft: ToolDraft, tool: ToolRef) => Promise<ToolFailureView | null>;

/** Met le focus sur le premier champ en erreur (dans l'ordre du formulaire). */
export function focusFirst(uid: string, fields: readonly string[], errors: object) {
  const first = fields.find((field) => (errors as Record<string, string | undefined>)[field]);
  if (first) document.getElementById(`${uid}-${first}`)?.focus();
}

export const input = FIELD;
export const label = "mb-1.5 block text-sm font-bold";
export const errorText = "mt-1 text-sm text-danger";
export const secondary = BUTTON.secondary;
export const primary = BUTTON.primary;
export const quiet = BUTTON.secondary;

export function Field({
  id,
  text,
  error,
  children,
}: {
  id: string;
  text: string;
  error?: string;
  children: (props: {
    id: string;
    "aria-invalid": true | undefined;
    "aria-describedby": string | undefined;
  }) => ReactNode;
}) {
  return (
    <div>
      <label htmlFor={id} className={label}>
        {text}
      </label>
      {children({
        id,
        "aria-invalid": error ? true : undefined,
        "aria-describedby": error ? `${id}-err` : undefined,
      })}
      <p id={`${id}-err`} role="alert" className={error ? errorText : "sr-only"}>
        {error}
      </p>
    </div>
  );
}
