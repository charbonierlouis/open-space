"use client";

import { useEffect, useState } from "react";
import type { ModelAvailabilityBridge } from "../application/model-availability-bridge";
import type { ModelAvailability } from "../domain/model-choice";

/** Modèles accessibles, tenus à jour par les réponses du bridge ; `unknown` tant qu'aucune n'est arrivée. */
export function useModelAvailabilityState(bridge: ModelAvailabilityBridge): ModelAvailability {
  const [availability, setAvailability] = useState<ModelAvailability>({ status: "unknown" });
  useEffect(() => bridge.subscribe(setAvailability), [bridge]);
  return availability;
}
