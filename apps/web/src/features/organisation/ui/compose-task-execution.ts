import { DispatchTasks } from "../application/dispatch-tasks";
import { OPEN_GATE, type DispatchGate } from "../application/task-execution";
import type { OrganisationSession } from "../application/organisation-session";
import { ReconcileTaskExecution } from "../application/reconcile-task-execution";
import { RelayTaskLifecycle } from "../application/relay-task-lifecycle";
import { ResumeTaskExecution } from "../application/resume-task-execution";
import { RunTaskExecution } from "../application/run-task-execution";
import { SerialQueue } from "../application/serial-queue";
import { HttpOrganisationApi } from "../infrastructure/http-organisation-api";
import {
  BridgeTaskExecutionLink,
  type ChannelLike,
} from "../infrastructure/bridge-task-execution-link";
import { BrowserScheduler } from "../infrastructure/system/browser-scheduler";
import { browserFetch } from "./browser-fetch";

/**
 * Racine de composition de l'exécution des tâches côté navigateur : le lien vers l'ordinateur
 * (à travers le canal du bridge), l'API locale par `fetch` et les cas d'usage. Rien n'est écouté
 * avant `start()`. La session de l'Organisation est rechargée après chaque écriture du serveur.
 */
export function composeTaskExecution(
  channel: ChannelLike,
  session: Pick<OrganisationSession, "refresh">,
  gate: DispatchGate = OPEN_GATE,
  negotiatedVersion: () => number | null = () => null,
): RunTaskExecution {
  const api = new HttpOrganisationApi(browserFetch);
  const link = new BridgeTaskExecutionLink(channel, negotiatedVersion);
  const queue = new SerialQueue();
  const reload = () => session.refresh();
  const scheduler = new BrowserScheduler();
  const relay = new RelayTaskLifecycle(api, reload, queue, scheduler);
  const dispatch = new DispatchTasks(api, link, scheduler, queue, gate);
  return new RunTaskExecution(
    link,
    relay,
    new ReconcileTaskExecution(api, reload, relay),
    dispatch,
    queue,
    new ResumeTaskExecution(api, link, relay, queue, reload, () => dispatch.announcedCapacity()),
  );
}
