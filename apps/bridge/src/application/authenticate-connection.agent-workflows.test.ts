import {
  AGENT_ACTIONS_PROTOCOL_VERSION,
  AGENT_WORKFLOW_ACTIONS_PROTOCOL_VERSION,
} from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { PairingDesk } from "../domain/connection/pairing-desk";
import type { DomainEvent } from "../domain/events";
import {
  organisationContext,
  workflowDraftInput,
  workflowsContext,
} from "../testing/organisation-fixtures";
import { FakeClock } from "../testing/fake-clock";
import { RecordingEventPublisher } from "../testing/recording-event-publisher";
import { assignCommand, createHarness } from "../testing/session-harness";
import { AuthenticateConnection, type ConnectionToAuthenticate } from "./authenticate-connection";
import type { PairingSecrets } from "./ports/pairing-secrets";

class Connection extends RecordingEventPublisher implements ConnectionToAuthenticate {
  readonly connectionId = "c9";
  readonly log: string[] = [];
  accept(): void {}
  deliverToken(): void {}
  override publish(event: DomainEvent): void {
    this.log.push(event.kind);
    super.publish(event);
  }
}

function setup() {
  const h = createHarness();
  h.agentActionAudience.open = ["c1"];
  h.core.assignTask.execute(
    assignCommand({ organisation: organisationContext({ workflows: workflowsContext() }) }),
  );
  const { callbacks } = h.launcher.launches[0]!;
  const secrets: PairingSecrets = {
    generateToken: () => "g",
    generatePairingCode: () => "ABCDEF",
    matches: (a, b) => a === b,
  };
  const authenticate = new AuthenticateConnection(
    secrets,
    h.core.snapshotSessions,
    h.core.replayPendingPermissions,
    { desk: new PairingDesk(), rotation: { afterAttempt: () => {} }, clock: new FakeClock(1) },
    h.core.usage,
    h.core.agentActions,
  );
  return { h, callbacks, authenticate };
}

describe("AuthenticateConnection — rejeu des actions de workflow (#213)", () => {
  const hello = (
    connection: Connection,
    authenticate: ReturnType<typeof setup>["authenticate"],
    protocolVersion: number,
  ) => authenticate.execute({ kind: "hello", protocolVersion, token: "tok" }, "tok", connection);

  it("une connexion v24 reçoit un create_workflow en attente", () => {
    const { callbacks, authenticate } = setup();
    void callbacks.organisation!.workflows!.createWorkflow(workflowDraftInput);
    const connection = new Connection();
    hello(connection, authenticate, AGENT_WORKFLOW_ACTIONS_PROTOCOL_VERSION);
    expect(connection.ofKind("AgentActionRequested")).toHaveLength(1);
  });

  it("une connexion v23 ne reçoit jamais un create_workflow ni un create_task avec workflowId", () => {
    const { callbacks, authenticate } = setup();
    void callbacks.organisation!.workflows!.createWorkflow(workflowDraftInput);
    const connection = new Connection();
    hello(connection, authenticate, AGENT_ACTIONS_PROTOCOL_VERSION);
    expect(connection.ofKind("AgentActionRequested")).toHaveLength(0);
  });

  it("une connexion v23 reçoit un create_task sans workflowId, comme en #212", () => {
    const { callbacks, authenticate } = setup();
    void callbacks.organisation!.createTask({ title: "Doc" });
    const connection = new Connection();
    hello(connection, authenticate, AGENT_ACTIONS_PROTOCOL_VERSION);
    expect(connection.ofKind("AgentActionRequested")).toHaveLength(1);
  });
});
