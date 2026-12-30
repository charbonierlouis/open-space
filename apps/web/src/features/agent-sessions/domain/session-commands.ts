import type { Id } from "@open-space/shared/domain";

/** Ce que l'utilisateur demande aux sessions des agents. */
export type SessionCommand =
  | { readonly type: "InterruptAgent"; readonly agentId: Id }
  /** Ajoute une consigne à la tâche en cours, sans l'interrompre (#421). */
  | {
      readonly type: "SendTaskMessage";
      readonly taskId: Id;
      readonly attemptId: Id;
      readonly messageId: Id;
      readonly text: string;
    }
  /** Met la tâche en pause (#423). La reprise passe par le serveur, qui réserve la place. */
  | { readonly type: "PauseTask"; readonly taskId: Id; readonly attemptId: Id }
  /** Regarder le navigateur de l'agent : la connexion reçoit ses images. */
  | { readonly type: "WatchBrowser"; readonly agentId: Id }
  | { readonly type: "UnwatchBrowser"; readonly agentId: Id }
  /** « Arrêter » : coupe le navigateur de l'agent jusqu'à la fin de la tâche. */
  | { readonly type: "StopBrowser"; readonly agentId: Id }
  /** « Prendre la main » : une fenêtre s'ouvre sur l'ordinateur, l'agent attend. */
  | { readonly type: "TakeOverBrowser"; readonly agentId: Id }
  | { readonly type: "ResumeBrowser"; readonly agentId: Id }
  | {
      readonly type: "AnswerPermission";
      readonly requestId: Id;
      readonly allow: boolean;
      /** Raison du refus transmise à l'agent ; sans effet si `allow`. */
      readonly message?: string;
      /**
       * « Toujours autoriser » (#207) : le bridge relève le droit pour le reste de la session.
       * Seulement avec `allow` ; le lien ne l'envoie qu'à un bridge v21 ou plus.
       */
      readonly alwaysAllow?: true;
    };
