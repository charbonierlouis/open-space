"use client";

import { useCallback, type ReactNode } from "react";
import type { Group } from "three";
import type { AgentAnchors } from "./agent-anchors";

/** Groupe qui suit un agent dans ses déplacements (voir `AgentAnchors`) ; au repos, sans décalage. */
export function AgentAnchor({
  anchors,
  agentId,
  grounded = false,
  children,
}: {
  anchors: AgentAnchors;
  agentId: string;
  grounded?: boolean;
  children: ReactNode;
}) {
  const attach = useCallback(
    (group: Group | null) => (group ? anchors.attach(agentId, group, { grounded }) : undefined),
    [anchors, agentId, grounded],
  );
  return <group ref={attach}>{children}</group>;
}
