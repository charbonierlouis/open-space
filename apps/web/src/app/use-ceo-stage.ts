"use client";

import { useEffect, useRef, useState } from "react";
import {
  CEO_GESTURE_DURATION_MS,
  reduceCeoStage,
  type CeoStage,
} from "@/features/office-scene/domain/ceo-stage";
import { ceoStageEvents, initialCeoStage, type CeoRequestsSnapshot } from "./ceo-stage-events";

/**
 * Ce que fait le CEO dans la scène (#89), déduit des décisions en cours (#88) : il lit pendant qu'il
 * réfléchit, fait un geste vers l'agent choisi quand la décision tombe, puis revient au repos au bout
 * de `CEO_GESTURE_DURATION_MS`. L'état React ne change qu'à ces transitions.
 */
export function useCeoStage(requests: CeoRequestsSnapshot): CeoStage {
  const [stage, setStage] = useState<CeoStage>(() => initialCeoStage(requests));
  const previous = useRef<CeoRequestsSnapshot>(requests);

  useEffect(() => {
    const events = ceoStageEvents(previous.current, requests);
    previous.current = requests;
    if (events.length === 0) return;
    setStage((current) => events.reduce(reduceCeoStage, current));
  }, [requests]);

  // Le geste est limité dans le temps : retour au repos.
  useEffect(() => {
    if (stage.mode !== "delegating") return;
    const timer = setTimeout(
      () => setStage((current) => reduceCeoStage(current, { type: "gesture-ended" })),
      CEO_GESTURE_DURATION_MS,
    );
    return () => clearTimeout(timer);
  }, [stage]);

  return stage;
}
