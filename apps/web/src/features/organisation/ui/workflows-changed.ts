/**
 * Signal « la liste des workflows a changé » (#213) : un agent vient de créer un workflow pendant que la
 * fenêtre est ouverte. La composition notifie, la liste s'abonne et se relit.
 */
export class WorkflowsChanged {
  private readonly listeners = new Set<() => void>();

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  notify(): void {
    for (const listener of [...this.listeners]) listener();
  }
}

/** Le signal de l'application. */
export const workflowsChanged = new WorkflowsChanged();
