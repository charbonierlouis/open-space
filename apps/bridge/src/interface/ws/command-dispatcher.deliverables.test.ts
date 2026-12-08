import type { BridgeEvent } from "@open-space/shared/contracts";
import { describe, expect, it } from "vitest";
import type { DeliverableRequest } from "../../application/read-deliverable";
import type { DeliverableTransport } from "../../application/ports/deliverable-transport";
import type { WorkspaceEvent } from "../../domain/workspace/events";
import { CommandDispatcher } from "./command-dispatcher";
import {
  inertBrowserDeps,
  inertClaudeSignInDeps,
  inertDeliverableDeps,
  inertUpdateDeps,
} from "./testing/browser-deps";

interface ReadCall {
  connectionId: string;
  request: DeliverableRequest;
  transport: DeliverableTransport;
}

function setup() {
  const replies: BridgeEvent[] = [];
  const reads: ReadCall[] = [];
  const reveals: Array<{
    connectionId: string;
    request: DeliverableRequest;
    send: (e: WorkspaceEvent) => void;
  }> = [];
  const dispatcher = new CommandDispatcher({
    ...inertUpdateDeps,
    ...inertBrowserDeps,
    ...inertClaudeSignInDeps,
    ...inertDeliverableDeps,
    assignTask: { execute: () => {} },
    interruptAgent: { execute: () => {} },
    respondToPermission: { execute: () => true },
    listProjects: { execute: () => ({ names: [], truncated: false }) },
    decideCeo: { execute: () => Promise.resolve(), reject: () => {} },
    linkTool: { execute: () => {} },
    checkTools: { execute: () => [] },
    checkModels: { execute: () => Promise.resolve({ status: "unknown" }) },
    readDeliverable: {
      execute: (connectionId, request, transport) =>
        reads.push({ connectionId, request, transport }),
    },
    revealDeliverable: {
      execute: (connectionId, request, send) => reveals.push({ connectionId, request, send }),
    },
  });
  return { dispatcher, replies, reads, reveals };
}

const request = { requestId: "r1", workingDirectory: "projet", path: "a.md" };

describe("CommandDispatcher — livrables (#124)", () => {
  it("deliverable.read : appelle le cas d'usage avec la connexion ; les événements vont à l'émetteur seul", () => {
    const { dispatcher, replies, reads } = setup();
    dispatcher.dispatch(
      { ok: true, command: { kind: "deliverableRead", request } },
      (e) => replies.push(e),
      { origin: "http://localhost:3000", connectionId: "c7" },
    );
    expect(reads).toHaveLength(1);
    expect(reads[0]).toMatchObject({ connectionId: "c7", request });
    reads[0]!.transport.send({
      kind: "DeliverableChunkSent",
      requestId: "r1",
      seq: 0,
      total: 1,
      bytes: 2,
      data: "aGk=",
    });
    reads[0]!.transport.send({
      kind: "DeliverableAccessFailed",
      requestId: "r1",
      reason: "too_large",
      bytes: 99,
    });
    expect(replies).toEqual([
      { type: "deliverable.chunk", requestId: "r1", seq: 0, total: 1, bytes: 2, data: "aGk=" },
      { type: "deliverable.failed", requestId: "r1", reason: "too_large", bytes: 99 },
    ]);
  });

  it("la contre-pression vient de la connexion (contexte), à défaut elle est immédiate", async () => {
    const { dispatcher, reads } = setup();
    let drained = 0;
    dispatcher.dispatch({ ok: true, command: { kind: "deliverableRead", request } }, () => {}, {
      origin: "o",
      connectionId: "c1",
      drained: () => {
        drained += 1;
        return Promise.resolve();
      },
    });
    await reads[0]!.transport.drained();
    expect(drained).toBe(1);
    dispatcher.dispatch({ ok: true, command: { kind: "deliverableRead", request } }, () => {});
    await expect(reads[1]!.transport.drained()).resolves.toBeUndefined();
  });

  it("deliverable.reveal : réponses revealed et failed à l'émetteur seul", () => {
    const { dispatcher, replies, reveals } = setup();
    dispatcher.dispatch(
      { ok: true, command: { kind: "deliverableReveal", request } },
      (e) => replies.push(e),
      { origin: "o", connectionId: "c3" },
    );
    expect(reveals[0]).toMatchObject({ connectionId: "c3", request });
    reveals[0]!.send({ kind: "DeliverableRevealed", requestId: "r1" });
    reveals[0]!.send({
      kind: "DeliverableAccessFailed",
      requestId: "r1",
      reason: "reveal_unavailable",
    });
    expect(replies).toEqual([
      { type: "deliverable.revealed", requestId: "r1" },
      { type: "deliverable.failed", requestId: "r1", reason: "reveal_unavailable" },
    ]);
  });
});
