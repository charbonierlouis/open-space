import { AnswerPermission } from "../application/answer-permission";
import { BrowserFrames } from "../application/browser-frames";
import { ControlBrowser } from "../application/control-browser";
import { InterruptAgent } from "../application/interrupt-agent";
import { LiveSessions } from "../application/live-sessions";
import { PauseTask } from "../application/pause-task";
import { SendTaskMessage } from "../application/send-task-message";
import type { Clock, ToolAutoAllowedCheck, ToolForbiddenCheck } from "../application/ports";
import { WatchBrowserView } from "../application/watch-browser-view";
import { BridgeSessionLink, type ChannelLike } from "../infrastructure/bridge-session-link";
import { SystemClock } from "../infrastructure/system-clock";

/**
 * Racine de composition du contexte : le lien vers les sessions (à travers le canal du bridge), le
 * magasin du travail en direct et les cas d'usage. Rien n'est écouté avant `sessions.start()`.
 */
export function composeLiveSessions(
  channel: ChannelLike,
  clock: Clock = new SystemClock(),
  forbids?: ToolForbiddenCheck,
  autoAllowed?: ToolAutoAllowedCheck,
) {
  const link = new BridgeSessionLink(channel);
  const sessions = new LiveSessions(link, clock, forbids, autoAllowed);
  const frames = new BrowserFrames(link);
  return {
    sessions,
    answerPermission: new AnswerPermission(link, sessions),
    interruptAgent: new InterruptAgent(link),
    pauseTask: new PauseTask(link, sessions),
    sendTaskMessage: new SendTaskMessage(link, sessions),
    frames,
    watchBrowser: new WatchBrowserView(link, (agentId) => frames.clear(agentId)),
    controlBrowser: new ControlBrowser(link),
  };
}
