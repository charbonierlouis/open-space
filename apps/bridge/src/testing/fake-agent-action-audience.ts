import type { AgentActionAudience } from "../application/ports/agent-action-audience";

/** Connexions authentifiées négociées en v23 ou plus : réglées à la main par le test. */
export class FakeAgentActionAudience implements AgentActionAudience {
  open: string[] = [];

  connections(): readonly string[] {
    return [...this.open];
  }
}
