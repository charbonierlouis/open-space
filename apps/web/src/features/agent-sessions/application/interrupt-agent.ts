import type { Id } from "@open-space/shared/domain";
import type { SessionLink } from "./ports";

/** Cas d'usage : interrompt la tâche en cours d'un agent ; `false` si l'ordinateur n'est pas relié. */
export class InterruptAgent {
  constructor(private readonly link: SessionLink) {}

  execute(agentId: Id): boolean {
    return this.link.send({ type: "InterruptAgent", agentId });
  }
}
