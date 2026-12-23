"use client";

import type { ReactNode } from "react";
import {
  prefersReducedMotion,
  watchReducedMotion,
} from "@/features/office-scene/ui/reduced-motion";
import { AmbianceProvider } from "@/features/settings/ui/ambiance-provider";

const SYSTEM = { prefersReduced: prefersReducedMotion, watch: watchReducedMotion };

/** Relie le réglage « Animations d'ambiance » (#245) à la préférence du système suivie par la scène. */
export function AmbianceHost({ children }: { children: ReactNode }) {
  return <AmbianceProvider system={SYSTEM}>{children}</AmbianceProvider>;
}
