import type { CeoEvent } from "./ceo/events";
import type { PermissionEvent } from "./permissions/events";
import type { SessionEvent } from "./sessions/events";

/** Fait métier du bridge, publié par les cas d'usage et traduit en `BridgeEvent` par l'interface. */
export type DomainEvent = SessionEvent | PermissionEvent | CeoEvent;
