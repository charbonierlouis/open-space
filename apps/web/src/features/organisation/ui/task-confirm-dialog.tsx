"use client";

import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { SubDialog } from "@/shared/ui/sub-dialog";

/**
 * Confirmation d'une action qui ne se rattrape pas facilement (supprimer, remettre à faire). Le choix sûr
 * (« garder ») reçoit le focus ; le refus de l'API s'affiche en `role="alert"`.
 */
export function TaskConfirmDialog({
  title,
  body,
  keepLabel,
  confirmLabel,
  pending,
  error,
  onConfirm,
  onClose,
}: {
  title: string;
  body: string;
  keepLabel: string;
  confirmLabel: string;
  pending: boolean;
  error: string | null;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <SubDialog
      title={title}
      onClose={onClose}
      closeBlocked={pending}
      initialFocus="[data-autofocus]"
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm text-[#34333D]">{body}</p>
        {error && (
          <p
            role="alert"
            className="rounded-xl bg-red-50 px-3 py-2 text-sm font-medium text-red-800"
          >
            {error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            data-autofocus=""
            disabled={pending}
            onClick={onClose}
            className={`min-h-11 rounded-xl bg-[#EEF2FF] px-4 text-sm font-extrabold text-[#4338CA] enabled:hover:bg-[#E0E7FF] disabled:opacity-50 ${FOCUS_RING}`}
          >
            {keepLabel}
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={onConfirm}
            className={`min-h-11 rounded-xl bg-[#B91C1C] px-4 text-sm font-extrabold text-white enabled:hover:bg-[#991B1B] disabled:opacity-50 ${FOCUS_RING}`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </SubDialog>
  );
}
