"use client";

import { useEffect, useState } from "react";
import type { ToolLinkBridge } from "../application/tool-link-bridge";
import { EMPTY_TOOL_LINK_STATE, applyToolLinkNotice, type ToolLinkState } from "./tool-link-state";

/** État de la liaison des outils, tenu à jour par les notices du bridge (état, vérification, tâches). */
export function useToolLinks(bridge: ToolLinkBridge): ToolLinkState {
  const [state, setState] = useState<ToolLinkState>(EMPTY_TOOL_LINK_STATE);
  useEffect(
    () => bridge.subscribe((notice) => setState((current) => applyToolLinkNotice(current, notice))),
    [bridge],
  );
  return state;
}
