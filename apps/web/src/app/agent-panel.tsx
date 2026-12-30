"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowLeftIcon } from "@/shared/ui/icons";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { BUTTON } from "@/shared/ui/button";
import { AgentLivePanel } from "@/features/agent-sessions/ui/agent-live-panel";
import { agentLiveView, confirmInterrupt } from "@/features/agent-sessions/ui/agent-live-view";
import { TaskPauseButton, TaskPauseNotice } from "@/features/agent-sessions/ui/task-pause-control";
import { taskPauseView } from "@/features/agent-sessions/ui/task-pause-view";
import { TaskMessageComposer } from "@/features/agent-sessions/ui/task-message-composer";
import { messageTask } from "@/features/agent-sessions/ui/task-message-view";
import { BrowserLiveView } from "@/features/agent-sessions/ui/browser-live-view";
import { browserView } from "@/features/agent-sessions/ui/browser-view";
import { AgentTabs } from "@/features/agent-sessions/ui/agent-tabs";
import { useSharedBridgeConnection } from "@/features/bridge-connection/ui/bridge-connection-provider";
import { agentChatAccess } from "@/features/organisation/domain/agent-chat";
import { isCeoAgent } from "@/features/organisation/domain/ceo";
import { hasProject } from "@/features/organisation/domain/office";
import type { Agent } from "@/features/organisation/domain/agent";
import { AgentDeliverables } from "@/features/organisation/ui/agent-deliverables";
import { isAwaitingAnswer } from "@/features/organisation/domain/task";
import { isPaused } from "@/features/organisation/domain/task-pause";
import { QuestionThreadCard } from "@/features/organisation/ui/question-thread-card";
import { questionThreads } from "@/features/organisation/ui/task-question-view";
import { useOrganisation } from "@/features/organisation/ui/organisation-provider";
import { useWorkflowRuns } from "@/features/organisation/ui/workflow-runs-provider";
import { isSessionPending, panelStepLine } from "@/features/organisation/ui/workflow-run-view";
import type { TeamFocusRegistry } from "@/features/organisation/ui/team-focus";
import { INITIAL_PANEL_TAB, tabAfterCloseAttempt, type PanelTab } from "./agent-panel-state";
import { agentDay } from "@/features/my-day/domain/day-summary";
import { agentDayLine } from "@/features/my-day/ui/day-view";
import { AgentChatHost } from "./agent-chat-host";
import { answeringThenDispatch } from "./task-actions";
import { useLiveWork } from "./live-work-provider";
import { useMyDay } from "./my-day-provider";

/**
 * Fiche d'un agent dans le tiroir « Mon équipe » : onglets « En direct » et « Fiche ». Seul endroit
 * qui réunit l'agent, ses tâches (`organisation`) et son travail en direct (`agent-sessions`).
 * `sheet` est la fiche actuelle, gardée montée sous l'onglet « Fiche » (sa saisie n'est pas perdue).
 */
export function AgentPanel({
  agent,
  sheet,
  hidden,
  onBack,
  registry,
  closeAttempt,
  onOpenTasks,
  onOpenChat,
  chatDismissed,
}: {
  agent: Agent;
  sheet: ReactNode;
  /** La confirmation du renvoi est affichée par-dessus. */
  hidden: boolean;
  onBack: () => void;
  /** Reçoit le bouton retour : c'est lui qui prend le focus à l'ouverture. */
  registry: TeamFocusRegistry;
  /** Tentatives de fermeture retenues par la garde : chacune ramène sur la « Fiche » (avertissement). */
  closeAttempt: number;
  /** Ouvre la fenêtre Tâches (depuis « Voir dans les tâches » et « Lui confier une tâche »). */
  onOpenTasks: () => void;
  /** Une seule discussion à la fois : la page ferme celle du CEO. */
  onOpenChat: () => void;
  /** La discussion du CEO est ouverte : celle de l'agent se retire. */
  chatDismissed: boolean;
}) {
  const { tasks, offices, answerQuestion } = useOrganisation();
  const { runs } = useWorkflowRuns();
  const {
    activities,
    journals,
    attempts,
    pauses,
    taskPauseSupported,
    pauseTask,
    resumeTask,
    browsers,
    browser,
    permissions,
    linked,
    interrupt,
    taskMessageAvailability,
    sendTaskMessage,
    answerPermission,
    requestDispatch,
    usage,
  } = useLiveWork();
  const threads = questionThreads(agent.id, tasks);
  const answer = useMemo(
    () => answeringThenDispatch(answerQuestion, requestDispatch),
    [answerQuestion, requestDispatch],
  );
  const day = useMyDay();
  const [tab, setTab] = useState<PanelTab>(INITIAL_PANEL_TAB);
  const [seenAttempt, setSeenAttempt] = useState(closeAttempt);
  if (seenAttempt !== closeAttempt) {
    setSeenAttempt(closeAttempt);
    setTab(tabAfterCloseAttempt(tab, seenAttempt, closeAttempt));
  }
  const [chatOpen, setChatOpen] = useState(false);
  if (chatOpen && (chatDismissed || seenAttempt !== closeAttempt)) setChatOpen(false);
  const chatButton = useRef<HTMLButtonElement>(null);
  // Discussion fermée : le focus retourne au bouton qui l'avait ouverte.
  const wasChatting = useRef(false);
  useEffect(() => {
    if (wasChatting.current && !chatOpen) chatButton.current?.focus();
    wasChatting.current = chatOpen;
  }, [chatOpen]);
  const { state: bridge } = useSharedBridgeConnection();
  const office = offices.find((candidate) => candidate.id === agent.officeId);
  const chatAccess = agentChatAccess({
    connected: bridge.status === "connected",
    protocolVersion: bridge.status === "connected" ? bridge.negotiatedProtocolVersion : null,
    hasProject: office !== undefined && hasProject(office),
  });
  // « depuis N min » se rafraîchit toutes les 30 s.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const panelTasks = useMemo(() => {
    return tasks.map((task) => {
      const run = runs[task.id];
      const workflowStep = run && task.status === "in_progress" ? panelStepLine(run) : null;
      return {
        id: task.id,
        title: task.title,
        description: task.description,
        status: task.status,
        agentId: task.agentId,
        updatedAt: task.updatedAt,
        ...(task.usage ? { durationMs: task.usage.durationMs } : {}),
        ...(workflowStep ? { workflowStep } : {}),
        ...(run && task.status === "in_progress" && isSessionPending(run)
          ? { notStarted: true }
          : {}),
        ...(isAwaitingAnswer(task) ? { awaitingAnswer: true } : {}),
        ...(isPaused(task) ? { paused: true } : {}),
      };
    });
  }, [tasks, runs]);
  const journal = journals[agent.id];
  const activity = activities[agent.id];
  const view = agentLiveView({
    agentId: agent.id,
    name: agent.name,
    officeName: offices.find((office) => office.id === agent.officeId)?.name ?? "bureau",
    tasks: panelTasks,
    activity,
    linked,
    pauses,
    now: now,
    // Limite d'utilisation atteinte (#15) : l'agent attend la remise à zéro ; part du jour au pied.
    paused: usage.state.pause !== null,
    dayLine: day.state.summary ? agentDayLine(agentDay(day.state.summary, agent.id)) : null,
    ...(journal ? { journal } : {}),
  });

  const currentTask = messageTask(view.current, attempts);
  const attemptId = currentTask?.attemptId;
  const pauseTarget = currentTask && attemptId ? { taskId: currentTask.taskId, attemptId } : null;

  // Pause (#423) : seulement pour une tâche dont la tentative est connue.
  const pause = view.current
    ? taskPauseView({
        ...pauses[view.current.taskId],
        name: agent.name,
        phase: view.current.phase,
        supported: taskPauseSupported,
        linked,
      })
    : null;

  // Vue du navigateur : le flux n'est demandé que si l'onglet « En direct » est à l'écran.
  const agentBrowser = browsers[agent.id];
  const browserModel = agentBrowser
    ? browserView({ name: agent.name, browser: agentBrowser, permissions })
    : null;
  const frames = useMemo(
    () => ({
      subscribe: (listener: () => void) => browser.frames.subscribe(agent.id, listener),
      get: () => browser.frames.get(agent.id),
    }),
    [browser, agent.id],
  );
  const watchBrowser = useCallback(
    (watch: boolean) => browser.watch(agent.id, watch),
    [browser, agent.id],
  );
  const noLink = "L'ordinateur n'est pas relié : rien n'a été envoyé.";

  // Une seule forme d'arbre : masquer l'enveloppe ne démonte rien (la saisie de la fiche survit).
  return (
    <div hidden={hidden} className="pt-3">
      {chatOpen && (
        <AgentChatHost
          agent={agent}
          officeName={office?.name ?? "bureau"}
          tasks={tasks}
          access={chatAccess}
          onClose={() => setChatOpen(false)}
        />
      )}
      <div hidden={chatOpen}>
        <div className="mx-6 mb-2 pr-12 max-sm:mx-5">
          <button
            type="button"
            ref={(element) => registry.sheetBack(element)}
            onClick={onBack}
            className={`-ml-2 flex min-h-11 items-center gap-2 rounded-xl px-2 text-sm font-bold text-accent hover:bg-accent/10 ${FOCUS_RING}`}
          >
            <ArrowLeftIcon className="size-4" />
            Mon équipe
          </button>
        </div>
        {tab === "live" && (
          <p className="mx-6 mb-3 max-sm:mx-5">
            <span className="block text-xl font-bold break-words">{agent.name}</span>
            <span className="block text-sm text-muted">{agent.role}</span>
          </p>
        )}
        {!isCeoAgent(agent) && (
          <div className="mx-6 mb-3 grid justify-items-start gap-1 max-sm:mx-5">
            <button
              ref={chatButton}
              type="button"
              disabled={chatAccess.kind !== "available"}
              aria-describedby={chatAccess.kind !== "available" ? "agent-chat-why" : undefined}
              onClick={() => {
                onOpenChat();
                setChatOpen(true);
              }}
              className={BUTTON.primary}
            >
              Discuter
            </button>
            {chatAccess.kind !== "available" && (
              <p id="agent-chat-why" className="text-sm text-muted">
                {chatAccess.reason}
              </p>
            )}
          </div>
        )}
        <AgentTabs
          selected={tab}
          onSelect={(id) => setTab(id === "sheet" || id === "deliverables" ? id : "live")}
          tabs={[
            {
              id: "live",
              label: "En direct",
              panel: (
                <>
                  {threads.length > 0 && (
                    <div className="mx-6 mb-4 flex flex-col gap-3 max-sm:mx-5">
                      {threads.map((thread) => (
                        <QuestionThreadCard
                          key={thread.taskId}
                          agentName={agent.name}
                          thread={thread}
                          onAnswer={answer}
                        />
                      ))}
                    </div>
                  )}
                  <AgentLivePanel
                    name={agent.name}
                    view={view}
                    entries={journal?.entries ?? []}
                    browser={
                      browserModel && (
                        <BrowserLiveView
                          name={agent.name}
                          view={browserModel}
                          frames={frames}
                          browserState={agentBrowser?.state ?? "idle"}
                          tabShown={tab === "live" && !chatOpen}
                          panelHidden={hidden}
                          onWatchChange={watchBrowser}
                          onPrimary={(kind) =>
                            (
                              kind === "takeover"
                                ? browser.takeOver(agent.id)
                                : browser.resume(agent.id)
                            )
                              ? null
                              : noLink
                          }
                          onStop={() => (browser.stop(agent.id) ? null : noLink)}
                          onAnswer={(requestId, allow) => answerPermission(requestId, { allow })}
                        />
                      )
                    }
                    composer={
                      <>
                        {pause && <TaskPauseNotice view={pause} />}
                        <TaskMessageComposer
                          key={agent.id}
                          name={agent.name}
                          availability={taskMessageAvailability}
                          task={currentTask}
                          paused={view.current?.phase === "paused"}
                          entries={journal?.entries ?? []}
                          onSend={(message) => sendTaskMessage({ agentId: agent.id, ...message })}
                          actions={
                            pause &&
                            pauseTarget && (
                              <TaskPauseButton
                                view={pause}
                                onPause={() => pauseTask(pauseTarget)}
                                onResume={() => resumeTask(pauseTarget.taskId)}
                              />
                            )
                          }
                        />
                      </>
                    }
                    onViewTasks={onOpenTasks}
                    onAssignTask={onOpenTasks}
                    onInterrupt={() => {
                      const result = confirmInterrupt(agent.id, interrupt);
                      return result.sent ? null : result.message;
                    }}
                  />
                </>
              ),
            },
            {
              id: "deliverables",
              label: "Livrables",
              panel: (
                <AgentDeliverables agentId={agent.id} name={agent.name} onOpenTask={onOpenTasks} />
              ),
            },
            { id: "sheet", label: "Fiche", panel: sheet },
          ]}
        />
      </div>
    </div>
  );
}
