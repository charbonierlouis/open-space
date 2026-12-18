import { PROTOCOL_VERSION } from "@open-space/shared/domain";
import type { AgentActionAudience } from "../application/ports/agent-action-audience";

/**
 * Connexions authentifiées capables de recevoir une action d'organisation : réglées à la main par
 * le test. Version négociée par connexion dans `versions` (défaut : la version courante).
 */
export class FakeAgentActionAudience implements AgentActionAudience {
  open: string[] = [];
  readonly versions = new Map<string, number>();

  connections(minProtocolVersion: number): readonly string[] {
    return this.open.filter(
      (id) => (this.versions.get(id) ?? PROTOCOL_VERSION) >= minProtocolVersion,
    );
  }
}
