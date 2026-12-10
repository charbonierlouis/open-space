"use client";

import { useEffect, useState } from "react";

/** La valeur, mais seulement après `delayMs` sans changement (annonces vocales : pas à chaque frappe). */
export function useDebounced<T>(value: T, delayMs: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return settled;
}
