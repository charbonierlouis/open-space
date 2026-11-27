import type { AgentSession } from "../domain/sessions/agent-session";
import { activityChanged } from "../domain/sessions/events";
import type { AgentActivity } from "@open-space/shared/domain";
import type { DomainEventPublisher } from "./ports/domain-event-publisher";

/** Retient l'activité sur la session (pour un instantané) puis la publie. */
export function announceActivity(
  publisher: DomainEventPublisher,
  session: AgentSession,
  activity: AgentActivity,
  detail?: string,
): void {
  session.noteActivity(activity, detail);
  publisher.publish(activityChanged(session, activity, detail));
}
