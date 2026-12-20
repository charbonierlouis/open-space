import { AGENT_ACTIONS_PROTOCOL_VERSION, PROTOCOL_VERSION } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { PairingDesk } from "../domain/connection/pairing-desk";
import type { DomainEvent } from "../domain/events";
import { organisationContext } from "../testing/organisation-fixtures";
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
  h.core.assignTask.execute(assignCommand({ organisation: organisationContext() }));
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

describe("AuthenticateConnection — rejeu des actions d'organisation (#212)", () => {
  it("une connexion négociée à la v23 ou plus reçoit l'action en attente, après les permission.request", async () => {
    const { callbacks, authenticate } = setup();
    void callbacks.askPermission(
      { tool: "Bash", input: { command: "ls" }, toolUseId: "u1" },
      new AbortController().signal,
    );
    void callbacks.organisation!.createTask({ title: "Doc" });
    const connection = new Connection();
    authenticate.execute(
      { kind: "hello", protocolVersion: PROTOCOL_VERSION, token: "tok" },
      "tok",
      connection,
    );
    const log = connection.log;
    expect(log.indexOf("AgentActionRequested")).toBeGreaterThan(log.indexOf("PermissionRequested"));
    expect(connection.ofKind("AgentActionRequested")).toHaveLength(1);
  });

  it("une connexion négociée en dessous de la v23 ne reçoit rien", () => {
    const { callbacks, authenticate } = setup();
    void callbacks.organisation!.createTask({ title: "Doc" });
    const connection = new Connection();
    authenticate.execute(
      { kind: "hello", protocolVersion: AGENT_ACTIONS_PROTOCOL_VERSION - 1, token: "tok" },
      "tok",
      connection,
    );
    expect(connection.ofKind("AgentActionRequested")).toHaveLength(0);
  });
});
