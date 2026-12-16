import type { ReactNode } from "react";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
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

export const input =
  "min-h-11 w-full rounded-xl border border-[#8E8EA0] bg-white px-3 py-2 text-sm text-[#1C1B22] aria-[invalid=true]:border-red-600 " +
  FOCUS_RING;
export const label = "mb-1.5 block text-sm font-bold";
export const errorText = "mt-1 text-sm text-red-700";
export const secondary = `min-h-11 rounded-xl bg-[#EEF2FF] px-4 py-2 text-sm font-bold text-[#4338CA] hover:bg-[#E0E7FF] disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`;
export const primary = `min-h-11 rounded-xl bg-[#4F46E5] px-4 py-2 text-sm font-bold text-white hover:bg-[#4338CA] disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`;
export const quiet = `min-h-11 rounded-xl px-4 py-2 text-sm font-bold text-[#1C1B22] hover:bg-zinc-100 disabled:opacity-50 ${FOCUS_RING}`;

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
