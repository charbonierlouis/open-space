import type { VisibilitySource } from "../application/ports";

/** Sous-ensemble de `document` utilisé ici (il n'existe pas au rendu serveur : résolu à l'usage). */
export interface DocumentLike {
  visibilityState: string;
  addEventListener(type: "visibilitychange", listener: () => void): void;
  removeEventListener(type: "visibilitychange", listener: () => void): void;
}

export class BrowserVisibility implements VisibilitySource {
  constructor(private readonly resolveDocument: () => DocumentLike = () => document) {}

  isVisible(): boolean {
    return this.resolveDocument().visibilityState !== "hidden";
  }

  onChange(listener: () => void): () => void {
    const doc = this.resolveDocument();
    doc.addEventListener("visibilitychange", listener);
    return () => doc.removeEventListener("visibilitychange", listener);
  }
}
