/** Événement d'un flux `text/event-stream` : nom (`message` par défaut) et donnée. */
export interface SseEvent {
  event: string;
  data: string;
}

/** Retire une seule espace après les deux-points, comme la spécification SSE. */
const fieldValue = (value: string): string => (value.startsWith(" ") ? value.slice(1) : value);

function parseBlock(block: string): SseEvent | undefined {
  let event: string | undefined;
  const data: string[] = [];
  for (const line of block.split("\n")) {
    if (line === "" || line.startsWith(":")) continue;
    const colon = line.indexOf(":");
    const field = colon === -1 ? line : line.slice(0, colon);
    const value = colon === -1 ? "" : fieldValue(line.slice(colon + 1));
    if (field === "event") event = value;
    else if (field === "data") data.push(value);
  }
  // Un bloc sans nom ni donnée (commentaire de maintien) n'est pas un événement.
  if (event === undefined && data.length === 0) return undefined;
  return { event: event || "message", data: data.join("\n") };
}

/**
 * Événements du texte lu d'un flux SSE. Seuls les événements COMPLETS (terminés par une ligne vide)
 * sont rendus ; `final` : le flux est fini, le dernier événement non terminé est rendu aussi.
 */
export function firstSseEvents(text: string, final = false): SseEvent[] {
  const normalized = text.replace(/\r\n?/g, "\n");
  const blocks = normalized.split("\n\n");
  const unfinished = blocks.pop() ?? "";
  if (final) blocks.push(unfinished);
  return blocks.flatMap((block) => {
    const event = parseBlock(block);
    return event ? [event] : [];
  });
}

/** Arrêt de lecture : un premier événement complet est arrivé. */
export const hasFirstSseEvent = (text: string): boolean => firstSseEvents(text).length > 0;
