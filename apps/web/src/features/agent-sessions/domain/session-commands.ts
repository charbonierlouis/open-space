import type { Id } from "@open-space/shared/domain";

/** Ce que l'utilisateur demande aux sessions des agents. */
export type SessionCommand =
  | { readonly type: "InterruptAgent"; readonly agentId: Id }
  | {
      readonly type: "AnswerPermission";
      readonly requestId: Id;
      readonly allow: boolean;
      /** Raison du refus transmise à l'agent ; sans effet si `allow`. */
      readonly message?: string;
    };
