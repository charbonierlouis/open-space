"use client";

import { useEffect, useMemo, useState } from "react";
import type { Agent } from "@/features/organisation/domain/agent";
import { AgentDot } from "@/features/organisation/ui/agent-dot";
import { toAvatar } from "@/features/organisation/ui/office-cards-view";
import { useOrganisation } from "@/features/organisation/ui/organisation-provider";
import { ModalWindow } from "@/shared/ui/modal-window";
import { useLiveWork } from "../live-work-provider";
import {
  answerFor,
  notificationTarget,
  resolveFocus,
  shortDetail,
  stepFocus,
  type Focus,
} from "./permission-queue";
import { permissionView, type PermissionView, type Requester } from "./permission-view";

const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]";

function useNow(): number {
  const [now, setNow] = useState(0);
  useEffect(() => {
    // `Date.now()` n'est lu qu'ici, jamais pendant le rendu (Next 16 : valeur instable).
    const first = setTimeout(() => setNow(Date.now()), 0);
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, []);
  return now;
}

/** Qui demande, d'après les agents et les bureaux (un agent inconnu garde un nom neutre). */
function useRequesterOf() {
  const { offices, agentsByOffice } = useOrganisation();
  return (agentId: string): Requester & { background: string } => {
    for (const office of offices) {
      const agent: Agent | undefined = agentsByOffice[office.id]?.find((a) => a.id === agentId);
      if (agent) {
        const avatar = toAvatar(agent);
        return {
          name: agent.name,
          role: agent.role,
          officeName: office.name,
          initial: avatar.initial,
          color: agent.appearance.color,
          background: avatar.background,
        };
      }
    }
    return {
      name: "Un agent",
      role: "",
      officeName: "",
      initial: "?",
      color: "#5B5A66",
      background: "#F4F4F5",
    };
  };
}

function DetailBlock({ view }: { view: PermissionView }) {
  return (
    <div className="space-y-2">
      <p className="text-sm font-bold">{view.action}</p>
      <pre className="max-h-48 overflow-auto rounded-2xl bg-[#1C1B22] px-4 py-3 font-mono text-sm break-words whitespace-pre-wrap text-white">
        {view.detail}
      </pre>
      {view.before !== undefined || view.after !== undefined ? (
        <div className="grid gap-2 sm:grid-cols-2">
          <div>
            <p className="text-xs font-bold text-[#B91C1C]">Avant</p>
            <pre className="max-h-32 overflow-auto rounded-xl bg-[#FEF2F2] p-3 font-mono text-xs break-words whitespace-pre-wrap">
              {view.before ?? ""}
            </pre>
          </div>
          <div>
            <p className="text-xs font-bold text-[#15803D]">Après</p>
            <pre className="max-h-32 overflow-auto rounded-xl bg-[#F0FDF4] p-3 font-mono text-xs break-words whitespace-pre-wrap">
              {view.after ?? ""}
            </pre>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function RequestBody({
  view,
  note,
  onNote,
}: {
  view: PermissionView;
  note: string;
  onNote: (note: string) => void;
}) {
  return (
    <div className="space-y-4">
      <DetailBlock view={view} />
      {view.incomplete !== null && (
        <p className="rounded-2xl border border-[#B45309] bg-[#FEF3C7] px-4 py-2 text-sm font-bold text-[#92400E]">
          {view.incomplete}
        </p>
      )}
      <p className="rounded-2xl border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3 text-sm text-[#92400E]">
        {view.risk}
      </p>
      <details>
        <summary
          className={`cursor-pointer text-sm font-bold text-[#4338CA] ${FOCUS_RING} rounded`}
        >
          Ajouter un mot pour {view.who.name} (facultatif)
        </summary>
        <label className="mt-2 block text-sm">
          <span className="sr-only">Votre mot pour {view.who.name}</span>
          <textarea
            value={note}
            onChange={(event) => onNote(event.target.value)}
            rows={2}
            maxLength={500}
            placeholder="Transmis à l'agent si vous refusez"
            className={`w-full rounded-xl border border-zinc-300 p-2 ${FOCUS_RING}`}
          />
        </label>
      </details>
    </div>
  );
}

/**
 * Demandes d'autorisation des agents : notification (la plus ancienne), pastille sous la barre du
 * haut, et fenêtre de détail. Fermer ou Échap ne répond pas : la demande reste en attente.
 * `blocked` : une autre fenêtre est ouverte, on n'empile rien par-dessus.
 */
export function PermissionsLayer({ blocked }: { blocked: boolean }) {
  const { permissions, answerPermission } = useLiveWork();
  const requesterOf = useRequesterOf();
  const now = useNow();
  const [later, setLater] = useState<ReadonlySet<string>>(new Set());
  const [open, setOpen] = useState<Focus | null>(null);
  const [note, setNote] = useState("");
  const [sendFailed, setSendFailed] = useState(false);

  const pending = useMemo(
    () => (now === 0 ? [] : permissions.filter((request) => request.expiresAt > now)),
    [permissions, now],
  );
  const current = open ? resolveFocus(pending, open) : null;
  // Plus rien à traiter : la fenêtre se ferme d'elle-même.
  // (Ajustement pendant le rendu : sans cela, une nouvelle demande rouvrirait la fenêtre.)
  if (open && !current) setOpen(null);

  const target = notificationTarget(pending, later);
  const show = (focus: Focus) => {
    setNote("");
    setSendFailed(false);
    setOpen(focus);
  };

  const respond = (allow: boolean) => {
    if (!current) return;
    const sent = answerPermission(current.request.requestId, answerFor(allow, note));
    setSendFailed(!sent);
    if (!sent) return;
    // La demande suivante prend sa place dans la file : `resolveFocus` retombe sur le même rang.
    setNote("");
  };

  const view =
    current &&
    permissionView({
      request: current.request,
      requester: requesterOf(current.request.agentId),
      now,
      index: current.index,
      total: pending.length,
    });
  const background = current ? requesterOf(current.request.agentId).background : "";

  return (
    <>
      {!blocked && !current && target && (
        <Notification
          request={target}
          requester={requesterOf(target.agentId)}
          now={now}
          onSee={() => show({ id: target.requestId, index: pending.indexOf(target) })}
          onLater={() => setLater(new Set(pending.map((request) => request.requestId)))}
        />
      )}
      {!blocked && !current && pending.length > 0 && (
        <div className="pointer-events-none fixed inset-x-0 top-[5.25rem] z-20 flex justify-center px-3">
          <button
            type="button"
            onClick={() => show({ id: pending[0]!.requestId, index: 0 })}
            className={`pointer-events-auto rounded-full bg-[#FEF3C7] px-4 py-2 text-sm font-bold text-[#92400E] shadow-[0_8px_24px_rgba(28,27,34,0.25)] ${FOCUS_RING}`}
          >
            {pending.length === 1
              ? "1 demande en attente"
              : `${pending.length} demandes en attente`}
          </button>
        </div>
      )}
      {current && view && !blocked && (
        <ModalWindow
          title={view.headline}
          subtitle={RequesterText(view.who)}
          icon={
            <AgentDot
              initial={view.who.initial}
              color={view.who.color}
              background={background}
              size="md"
            />
          }
          iconClassName="bg-transparent"
          onClose={() => setOpen(null)}
        >
          <div className="space-y-4">
            {pending.length > 1 && (
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  aria-label="Demande précédente"
                  disabled={current.index === 0}
                  onClick={() => show(stepFocus(pending, current.index, -1))}
                  className={`size-11 rounded-2xl text-lg enabled:hover:bg-zinc-100 disabled:opacity-40 ${FOCUS_RING}`}
                >
                  ‹
                </button>
                <p className="text-sm font-bold" aria-live="polite">
                  {view.position}
                </p>
                <button
                  type="button"
                  aria-label="Demande suivante"
                  disabled={current.index === pending.length - 1}
                  onClick={() => show(stepFocus(pending, current.index, 1))}
                  className={`size-11 rounded-2xl text-lg enabled:hover:bg-zinc-100 disabled:opacity-40 ${FOCUS_RING}`}
                >
                  ›
                </button>
              </div>
            )}
            <RequestBody key={current.request.requestId} view={view} note={note} onNote={setNote} />
            {sendFailed && (
              <p role="alert" className="text-sm font-bold text-[#B91C1C]">
                Votre ordinateur n&apos;est plus relié : la réponse n&apos;est pas partie.
              </p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-200 pt-4">
              <p className="text-sm text-[#5B5A66]">{view.countdown}</p>
              <div className="flex gap-3 max-sm:w-full">
                <button
                  type="button"
                  onClick={() => respond(false)}
                  className={`h-12 rounded-2xl border border-zinc-300 px-6 font-bold text-[#B91C1C] hover:bg-zinc-50 max-sm:flex-1 ${FOCUS_RING}`}
                >
                  Refuser
                </button>
                <button
                  type="button"
                  onClick={() => respond(true)}
                  className={`h-12 rounded-2xl bg-[#4F46E5] px-6 font-bold text-white hover:bg-[#4338CA] max-sm:flex-1 ${FOCUS_RING}`}
                >
                  Autoriser
                </button>
              </div>
            </div>
          </div>
        </ModalWindow>
      )}
    </>
  );
}

function RequesterText(who: Requester): string {
  return [who.name, who.role, who.officeName].filter((part) => part !== "").join(" · ");
}

function Notification({
  request,
  requester,
  now,
  onSee,
  onLater,
}: {
  request: Parameters<typeof permissionView>[0]["request"];
  requester: Requester;
  now: number;
  onSee: () => void;
  onLater: () => void;
}) {
  const view = permissionView({ request, requester, now, index: 0, total: 1 });
  return (
    <section
      role="status"
      aria-label="Demande d'un agent"
      className="fixed top-[8.5rem] left-6 z-30 w-[min(22rem,calc(100vw-1.5rem))] rounded-3xl bg-white p-4 shadow-[0_16px_40px_rgba(28,27,34,0.35)] motion-safe:animate-sheet-up max-sm:left-3"
    >
      <p className="font-bold">{requester.name} lève la main ✋</p>
      <p className="text-sm text-[#5B5A66]">{view.action}</p>
      <p className="mt-1 truncate font-mono text-xs">{shortDetail(view.detail)}</p>
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          onClick={onSee}
          className={`h-11 flex-1 rounded-2xl bg-[#4F46E5] px-4 text-sm font-bold text-white hover:bg-[#4338CA] ${FOCUS_RING}`}
        >
          Voir la demande
        </button>
        <button
          type="button"
          onClick={onLater}
          className={`h-11 rounded-2xl border border-zinc-300 px-4 text-sm font-bold hover:bg-zinc-50 ${FOCUS_RING}`}
        >
          Plus tard
        </button>
      </div>
    </section>
  );
}
