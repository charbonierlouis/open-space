"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { SubDialog } from "@/shared/ui/sub-dialog";
import type { CeoRequestEntry } from "../application/ceo-delegation";
import type { Agent } from "../domain/agent";
import type { CeoTeamMember } from "../domain/ceo-team";
import { AgentDot } from "./agent-dot";
import { ClaudeLoginCta, useResendGate } from "./claude-login-invitation";
import type { BoardCeo } from "./task-board-actions";
import {
  ceoDialogView,
  editedPrompt,
  teamChoices,
  type CeoDialogView,
  type ProposedAgent,
} from "./ceo-view";
import { avatarBackground } from "./office-cards-view";

const primary = `min-h-11 rounded-xl bg-[#4F46E5] px-4 text-sm font-extrabold text-white enabled:hover:bg-[#4338CA] disabled:opacity-50 ${FOCUS_RING}`;
const secondary = `min-h-11 rounded-xl border border-[#D4D4DE] bg-white px-4 text-sm font-extrabold enabled:hover:bg-zinc-100 disabled:opacity-50 ${FOCUS_RING}`;
const link = `min-h-11 rounded-xl px-3 text-sm font-bold text-[#4338CA] underline enabled:hover:bg-[#EEF2FF] disabled:opacity-50 ${FOCUS_RING}`;

/** Annonce vocale d'une étape (région `role="status"` toujours montée). */
function announcement(view: CeoDialogView): string {
  switch (view.kind) {
    case "thinking":
      return view.queued ? "Le CEO termine une autre décision d'abord." : "Le CEO réfléchit…";
    case "proposal":
      return `Le CEO propose de confier « ${view.taskTitle} » à ${view.agent?.name ?? "un agent"}. ${view.reason}`;
    case "hire":
      return `${view.message} ${view.reason}`;
    case "assigned":
      return view.message;
    // L'échec est déjà annoncé par son `role="alert"`.
    case "failed":
    case "idle":
      return "";
  }
}

/** Corps d'une étape : prend le focus à l'apparition (la proposition est le centre de l'attention). */
function Step({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div ref={ref} tabIndex={-1} data-autofocus="" className="flex flex-col gap-4 outline-none">
      {children}
    </div>
  );
}

function AgentLine({ agent, source }: { agent: ProposedAgent; source: Agent | undefined }) {
  const color = source?.appearance.color ?? "#6366F1";
  return (
    <div className="flex items-center gap-3">
      <AgentDot
        initial={agent.name.trim().charAt(0).toLocaleUpperCase("fr") || "?"}
        color={color}
        background={avatarBackground(color)}
      />
      <div className="min-w-0">
        <p className="text-sm font-bold break-words">
          {agent.name} <span className="font-medium text-[#4B4A55]">· {agent.role}</span>
        </p>
        <p className="text-xs text-[#4B4A55]">{agent.where}</p>
      </div>
    </div>
  );
}

/**
 * « Le CEO » : sa réflexion, sa proposition (maquette « Le CEO propose » : Accepter, Modifier,
 * Choisir quelqu'un d'autre), la suggestion d'embauche et le repli en cas d'échec (Redemander, choisir
 * un agent manuellement). Les textes du CEO sont affichés en texte brut.
 */
export function CeoDialog({
  task,
  entry,
  agents,
  ceo,
  onOpenShop,
  onClose,
}: {
  task: { id: string; title: string; description: string };
  entry: CeoRequestEntry | undefined;
  agents: readonly Agent[];
  ceo: BoardCeo;
  onOpenShop: () => void;
  onClose: () => void;
}) {
  const uid = useId();
  const view = ceoDialogView(entry, task.title);
  const [mode, setMode] = useState<"main" | "pick">("main");
  const gate = useResendGate();
  const [editing, setEditing] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [remember, setRemember] = useState(false);
  const [team, setTeam] = useState<readonly CeoTeamMember[] | "loading" | "unavailable">("loading");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const proposal = entry?.phase === "proposal" || entry?.phase === "assigning" ? entry : null;
  const reformulated = proposal?.decision.reformulatedPrompt ?? null;
  const busy = pending || proposal?.phase === "assigning" || view.kind === "assigned";

  const openPicker = async () => {
    setMode("pick");
    setError(null);
    if (proposal && proposal.team.length > 0) return setTeam(proposal.team);
    setTeam("loading");
    const loaded = await ceo.team();
    setTeam(loaded.ok ? loaded.value : "unavailable");
  };

  const accept = async () => {
    setPending(true);
    setError(null);
    if (remember) await ceo.setAutoAssign(true);
    const result = await ceo.accept(
      task.id,
      editing ? editedPrompt({ reformulated, description: task.description }, prompt) : undefined,
    );
    setPending(false);
    if (!result.ok) setError(result.error.message);
  };

  const choose = async (agentId: string) => {
    setPending(true);
    setError(null);
    const result = await ceo.chooseOther(task.id, agentId);
    setPending(false);
    if (result.ok) onClose();
    else setError(result.error.message);
  };

  const ask = () => {
    setMode("main");
    setEditing(false);
    setError(null);
    ceo.request(task);
  };

  const startEditing = () => {
    setPrompt(reformulated ?? task.description);
    setEditing(true);
  };

  const errorBlock = (message: string | null) =>
    message && (
      <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm font-medium text-red-800">
        {message}
      </p>
    );

  const picker = (
    <Step key="pick">
      <p className="text-sm text-[#4B4A55]">
        Choisissez la personne qui fera « {task.title} » : elle recevra la tâche dans son bureau.
      </p>
      {team === "loading" && (
        <p role="status" className="text-sm text-[#4B4A55]">
          Chargement de l&apos;équipe…
        </p>
      )}
      {team === "unavailable" && errorBlock("Impossible de lire l'équipe pour le moment.")}
      {Array.isArray(team) && team.length === 0 && (
        <p className="rounded-xl bg-[#FFFBEB] px-3 py-2 text-sm text-[#78350F]">
          Personne dans l&apos;équipe pour l&apos;instant : embauchez quelqu&apos;un depuis la
          Boutique.
        </p>
      )}
      {Array.isArray(team) && team.length > 0 && (
        <div role="group" aria-label="Agents de l'équipe" className="flex flex-col gap-1.5">
          {teamChoices(team).map((choice) => {
            const source = agents.find((agent) => agent.id === choice.agentId);
            const color = source?.appearance.color ?? "#6366F1";
            return (
              <button
                key={choice.agentId}
                type="button"
                disabled={busy}
                onClick={() => void choose(choice.agentId)}
                className={`flex min-h-12 items-center gap-3 rounded-xl border border-transparent px-3 py-2 text-left hover:bg-[#F5F3EF] disabled:opacity-60 ${FOCUS_RING}`}
              >
                <AgentDot
                  initial={choice.initial}
                  color={color}
                  background={avatarBackground(color)}
                />
                <span className="min-w-0">
                  <span className="block text-sm font-bold">{choice.name}</span>
                  <span
                    className={`block text-xs ${choice.busy ? "text-[#92400E]" : "text-[#166534]"}`}
                  >
                    {choice.detail}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}
      {errorBlock(error)}
      <button
        type="button"
        disabled={busy}
        onClick={() => setMode("main")}
        className={`${link} self-start`}
      >
        ← Retour
      </button>
    </Step>
  );

  const manual = (label: string) => (
    <button type="button" disabled={busy} onClick={() => void openPicker()} className={secondary}>
      {label}
    </button>
  );

  const body = (): ReactNode => {
    if (mode === "pick" && view.kind !== "assigned") return picker;
    switch (view.kind) {
      case "idle":
        return (
          <Step key="idle">
            <p className="text-sm text-[#34333D]">{view.body}</p>
            <div className="flex flex-wrap justify-end gap-2">
              {manual("Choisir un agent manuellement")}
              <button type="button" onClick={ask} className={primary}>
                Confier au CEO
              </button>
            </div>
          </Step>
        );
      case "thinking":
        return (
          <Step key="thinking">
            <p className="flex items-center gap-2 text-sm text-[#34333D]">
              <span
                aria-hidden="true"
                className="size-2 shrink-0 rounded-full bg-[#4F46E5] motion-safe:animate-pulse"
              />
              {view.body}
            </p>
            <p className="text-xs text-[#4B4A55]">
              Vous pouvez fermer cette fenêtre : la proposition vous attendra sur la carte de la
              tâche.
            </p>
            <button type="button" onClick={onClose} className={`${secondary} self-end`}>
              Continuer sans attendre
            </button>
          </Step>
        );
      case "proposal":
        return (
          <Step key="proposal">
            <section
              aria-labelledby={`${uid}-proposal`}
              className="flex flex-col gap-3 rounded-2xl border border-[#C7D2FE] bg-[#EEF2FF] p-4"
            >
              <h3 id={`${uid}-proposal`} className="text-sm font-extrabold text-[#3730A3]">
                <span aria-hidden="true">★ </span>Le CEO propose
              </h3>
              <p className="text-sm break-words">
                <span className="text-[#4B4A55]">Tâche : </span>
                <strong>{view.taskTitle}</strong>
              </p>
              {view.agent ? (
                <AgentLine
                  agent={view.agent}
                  source={agents.find((agent) => agent.id === proposal?.decision.agentId)}
                />
              ) : (
                <p className="text-sm text-[#4B4A55]">Un agent de l&apos;équipe.</p>
              )}
              <p className="text-sm break-words whitespace-pre-wrap">{view.reason}</p>
              {view.reformulatedPrompt !== null && !editing && (
                <div>
                  <p className="text-xs font-bold text-[#4B4A55]">Consigne reformulée</p>
                  <p className="mt-0.5 rounded-xl bg-white px-3 py-2 text-sm break-words whitespace-pre-wrap">
                    {view.reformulatedPrompt}
                  </p>
                </div>
              )}
              {editing && (
                <div>
                  <label htmlFor={`${uid}-prompt`} className="mb-1 block text-xs font-bold">
                    Consigne pour l&apos;agent
                  </label>
                  <textarea
                    id={`${uid}-prompt`}
                    value={prompt}
                    rows={5}
                    maxLength={8000}
                    disabled={busy}
                    onChange={(event) => setPrompt(event.target.value)}
                    className={`min-h-11 w-full resize-y rounded-xl border border-[#8E8EA0] bg-white px-3 py-2 text-sm ${FOCUS_RING}`}
                  />
                  <p className="mt-1 text-xs text-[#4B4A55]">
                    Vide, la description d&apos;origine est utilisée.
                  </p>
                </div>
              )}
            </section>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={remember}
                disabled={busy}
                onChange={(event) => setRemember(event.target.checked)}
                className={`size-5 ${FOCUS_RING}`}
              />
              Laisser le CEO confier directement la prochaine fois
            </label>
            {errorBlock(view.error ?? error)}
            <div className="flex flex-wrap justify-end gap-2">
              {manual("Choisir quelqu'un d'autre")}
              {!editing && (
                <button type="button" disabled={busy} onClick={startEditing} className={secondary}>
                  Modifier la consigne
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() => void accept()}
                className={primary}
              >
                {busy && view.assigning ? "Affectation…" : view.confirmLabel}
              </button>
            </div>
          </Step>
        );
      case "hire":
        return (
          <Step key="hire">
            <p className="text-sm font-bold">{view.message}</p>
            <p className="text-sm break-words whitespace-pre-wrap text-[#34333D]">{view.reason}</p>
            <p className="text-xs text-[#4B4A55]">
              Après l&apos;embauche, redemandez au CEO : il verra le nouveau profil.
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              {manual("Choisir un agent manuellement")}
              <button type="button" onClick={ask} className={secondary}>
                Redemander au CEO
              </button>
              <button type="button" onClick={onOpenShop} className={primary}>
                Ouvrir la boutique
              </button>
            </div>
          </Step>
        );
      case "failed":
        return (
          <Step key="failed">
            {errorBlock(view.message)}
            <div className="flex flex-wrap justify-end gap-2">
              {view.needsClaudeLogin && <ClaudeLoginCta />}
              {manual("Choisir un agent manuellement")}
              <button
                type="button"
                onClick={ask}
                disabled={view.needsClaudeLogin && gate.disabled}
                className={primary}
              >
                Redemander au CEO
              </button>
            </div>
            {view.needsClaudeLogin && gate.hint && (
              <p className="text-right text-xs text-[#5B5A66]">{gate.hint}</p>
            )}
          </Step>
        );
      case "assigned":
        return (
          <Step key="assigned">
            <p className="text-sm text-[#065F46]">{view.message}</p>
            <button type="button" onClick={onClose} className={`${primary} self-end`}>
              Fermer
            </button>
          </Step>
        );
    }
  };

  const heading = mode === "pick" && view.kind !== "assigned" ? "Choisir un agent" : view.heading;

  return (
    <SubDialog title={heading} onClose={onClose} closeBlocked={pending} width="34rem">
      {/* Région vocale toujours montée : l'annonce est lue au changement d'étape. */}
      <p role="status" className="sr-only">
        {announcement(view)}
      </p>
      {body()}
    </SubDialog>
  );
}
