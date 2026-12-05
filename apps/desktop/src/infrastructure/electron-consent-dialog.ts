import type {
  ConsentAnswer,
  ConsentPresenter,
  ConsentPrompt,
} from "../application/ports/consent-presenter";

/** Options de `dialog.showMessageBox` utilisées ici (sous-ensemble de `MessageBoxOptions`). */
export interface ConsentMessageBoxOptions {
  type: "warning" | "question";
  title: string;
  message: string;
  detail: string;
  buttons: string[];
  defaultId: number;
  cancelId: number;
  noLink: boolean;
}

/** Fenêtre parente invisible : la détruire ferme la boîte qui lui est attachée. */
export interface ParentWindowLike {
  destroy(): void;
  isDestroyed(): boolean;
}

export interface ElectronConsentDialogDeps {
  /** `dialog.showMessageBox(parent, options)`. */
  showMessageBox(
    parent: ParentWindowLike,
    options: ConsentMessageBoxOptions,
  ): Promise<{ response: number }>;
  createParent(): ParentWindowLike;
  /** Amène l'application au premier plan (macOS : `app.focus({ steal: true })`). */
  activate(): void;
}

const REFUSE = 0;
const ALLOW = 1;

/**
 * Accord local par boîte de dialogue native, quand il n'y a rien à saisir (plugin, navigateur) :
 * l'outil, son empreinte et ce qu'il pourra faire. « Refuser » est le bouton par défaut ET celui
 * d'Annuler (Échap, fermeture). Electron ne permet pas de fermer une boîte par programme : elle est
 * attachée à une fenêtre parente invisible, détruite à l'annulation (délai dépassé, arrêt du bridge) ;
 * la réponse est alors un refus immédiat, et une réponse tardive de la boîte est ignorée.
 */
export class ElectronConsentDialog implements ConsentPresenter {
  constructor(private readonly deps: ElectronConsentDialogDeps) {}

  async present(prompt: ConsentPrompt, signal: AbortSignal): Promise<ConsentAnswer> {
    if (signal.aborted) return { approved: false };
    this.deps.activate();
    const parent = this.deps.createParent();
    const close = () => {
      if (!parent.isDestroyed()) parent.destroy();
    };
    let onAbort = () => {};
    const aborted = new Promise<ConsentAnswer>((resolve) => {
      onAbort = () => {
        close();
        resolve({ approved: false });
      };
      signal.addEventListener("abort", onAbort, { once: true });
    });
    try {
      const answered = this.deps
        .showMessageBox(parent, messageBoxOptions(prompt))
        .then(({ response }): ConsentAnswer => ({ approved: response === ALLOW }));
      return await Promise.race([answered, aborted]);
    } finally {
      signal.removeEventListener("abort", onAbort);
      close();
    }
  }
}

function messageBoxOptions(prompt: ConsentPrompt): ConsentMessageBoxOptions {
  const detail = [
    ...prompt.lines,
    ...prompt.warnings.map((warning) => `Avertissement : ${warning}`),
    ...(prompt.question ? ["", prompt.question] : []),
  ].join("\n");
  return {
    type: prompt.warnings.length > 0 ? "warning" : "question",
    title: "Open Space",
    message: prompt.title,
    detail,
    buttons: ["Refuser", "Autoriser"],
    defaultId: REFUSE,
    cancelId: REFUSE,
    noLink: true,
  };
}
