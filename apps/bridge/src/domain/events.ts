import type { BrowserEvent } from "./browser/events";
import type { ConnectorEvent } from "./connectors/events";
import type { CeoEvent } from "./ceo/events";
import type { OrganisationEvent } from "./organisation/events";
import type { PermissionEvent } from "./permissions/events";
import type { SessionEvent } from "./sessions/events";
import type { ToolEvent } from "./tools/events";
import type { UsageEvent } from "./usage/events";
import type { WorkspaceEvent } from "./workspace/events";

/** Fait métier du bridge, publié par les cas d'usage et traduit en `BridgeEvent` par l'interface. */
export type DomainEvent =
  | SessionEvent
  | PermissionEvent
  | CeoEvent
  | ToolEvent
  | ConnectorEvent
  | BrowserEvent
  | WorkspaceEvent
  | UsageEvent
  | OrganisationEvent;
