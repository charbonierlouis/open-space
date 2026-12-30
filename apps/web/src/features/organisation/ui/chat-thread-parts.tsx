import { useLayoutEffect, useRef, type ReactNode } from "react";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { formatMessageTime } from "./ceo-chat-view";

// Briques communes des fils de discussion (CEO et agent).

/** Distance au bas (px) en dessous de laquelle le fil suit les nouveaux messages. */
const STICKY_PX = 80;

/** Texte du modèle ou de l'utilisateur : toujours du texte brut, avec ses retours à la ligne. */
export const BUBBLE = "max-w-[85%] rounded-xl px-3 py-2.5 text-sm break-words whitespace-pre-wrap";

/**
 * Le fil `role="log"`, annoncé poliment (chaque message ajouté est lu). Il suit les nouveaux messages
 * tant qu'on est en bas ; des messages plus anciens chargés en haut ne le font pas sauter.
 */
export function ChatLog({ firstId, children }: { firstId: string | null; children: ReactNode }) {
  const scroller = useRef<HTMLDivElement>(null);
  const stuck = useRef(true);
  const before = useRef<{ firstId: string | null; height: number }>({ firstId: null, height: 0 });
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const prepended = before.current.firstId !== null && before.current.firstId !== firstId;
    if (prepended) element.scrollTop += element.scrollHeight - before.current.height;
    else if (stuck.current) element.scrollTop = element.scrollHeight;
    before.current = { firstId, height: element.scrollHeight };
  });
  return (
    <div
      ref={scroller}
      role="log"
      aria-live="polite"
      aria-relevant="additions"
      aria-label="Messages de la discussion"
      tabIndex={0}
      onScroll={(event) => {
        const el = event.currentTarget;
        stuck.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICKY_PX;
      }}
      className={`flex flex-1 flex-col gap-3 overflow-y-auto p-3 ${FOCUS_RING}`}
    >
      {children}
    </div>
  );
}

/** Messages consécutifs d'un même auteur, avec son nom et l'heure. */
export function ChatGroup({
  authorLabel,
  startedAt,
  mine,
  now,
  timeZone,
  children,
}: {
  authorLabel: string;
  startedAt: number;
  mine: boolean;
  now: number;
  timeZone: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={`${authorLabel}, ${formatMessageTime(startedAt, now, timeZone)}`}
      className={`flex flex-col gap-1 ${mine ? "items-end" : "items-start"}`}
    >
      <p className="px-1 text-xs text-ink">
        <span className="font-bold">{authorLabel}</span>
        {" · "}
        <time dateTime={new Date(startedAt).toISOString()}>
          {formatMessageTime(startedAt, now, timeZone)}
        </time>
      </p>
      {children}
    </section>
  );
}

export function ChatTyping({ label }: { label: string }) {
  return (
    <p role="status" className="flex items-center gap-2 px-1 text-sm font-bold text-ink">
      {/* Seul le point décoratif clignote : le texte garde son contraste en permanence. */}
      <span
        aria-hidden="true"
        className="size-2 shrink-0 rounded-full bg-accent motion-safe:animate-pulse"
      />
      {label}
    </p>
  );
}

/** Réponse en cours : `aria-busy`, elle n'est lue qu'une fois ajoutée comme message. */
export function ChatStreaming({ label, text }: { label: string; text: string }) {
  return (
    <div className="flex flex-col items-start gap-1" aria-busy="true">
      <p className="px-1 text-xs font-bold text-ink">{label}</p>
      <p className={`${BUBBLE} bg-surface2 text-ink`}>{text}</p>
    </div>
  );
}
