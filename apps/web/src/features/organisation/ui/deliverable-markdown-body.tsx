"use client";

import { useMemo } from "react";
import { markdownElement } from "./deliverable-markdown";

/**
 * Corps Markdown d'un livrable. Ce module est le seul à tirer `react-markdown` et `remark-gfm` :
 * il est chargé à la demande (`next/dynamic` dans `deliverable-renderers.tsx`) pour rester hors du
 * bundle initial.
 */
export function MarkdownBody({ source }: { source: string }) {
  const element = useMemo(() => markdownElement(source), [source]);
  return <>{element}</>;
}
