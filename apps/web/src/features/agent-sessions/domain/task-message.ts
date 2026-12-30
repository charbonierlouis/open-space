import { MAX_TASK_MESSAGE_LENGTH } from "@open-space/shared/domain";

/**
 * Où en est un message de l'utilisateur à un agent en tâche (#421) : parti d'ici (`sending`), ajouté
 * à la session (`sent`), lu par l'agent (`read`), refusé (`rejected`) ou resté sans réponse parce que
 * la liaison a été coupée (`unconfirmed`).
 */
export type TaskMessageDelivery = "sending" | "sent" | "read" | "rejected" | "unconfirmed";

export type TaskMessageCheck =
  | { readonly kind: "empty" }
  | { readonly kind: "too_long"; readonly length: number; readonly excess: number }
  | { readonly kind: "valid"; readonly text: string };

/** Le texte saisi est-il envoyable ? Rogné, jamais coupé (mêmes bornes que le bridge). */
export function checkTaskMessage(draft: string): TaskMessageCheck {
  const text = draft.trim();
  if (text === "") return { kind: "empty" };
  const excess = text.length - MAX_TASK_MESSAGE_LENGTH;
  return excess > 0 ? { kind: "too_long", length: text.length, excess } : { kind: "valid", text };
}
