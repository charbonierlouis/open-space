import { PROTOCOL_VERSION } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { composeCeoDelegation } from "@/features/organisation/ui/compose-ceo-delegation";
import { BridgeConnection } from "@/features/bridge-connection/application/bridge-connection";
import { FakeBridgeTransport } from "../testing/fake-bridge-transport";
import { FakeClock } from "../testing/fake-clock";
import { FakeOrganisationApi } from "../testing/fake-organisation-api";
import { flush } from "../testing/flush";
import { FixedRandom } from "../testing/fixed-random";
import { ManualScheduler } from "../testing/manual-scheduler";
import { agentFixture, officeFixture, taskFixture } from "../testing/organisation-fixtures";

// Acceptation de la composition (#88) : la vraie connexion (`BridgeConnection`) sur un faux
// transport, la vraie couche anti-corruption et les vrais cas d'usage, sans socket ni serveur.

const HELLO = {
  type: "hello",
  protocolVersion: PROTOCOL_VERSION,
  bridgeVersion: "1.0.0",
  launchMode: "cli",
} as const;

function setup(autoAssign = false) {
  const transport = new FakeBridgeTransport();
  const connection = new BridgeConnection({
    transport,
    scheduler: new ManualScheduler(),
    clock: new FakeClock(),
    random: new FixedRandom(1),
  });
  const server = new FakeOrganisationApi({
    offices: [
      officeFixture({ id: "co", kind: "ceo", name: "Bureau du CEO" }),
      officeFixture({ id: "studio", name: "Studio Web", slot: { x: 1, y: 0 } }),
    ],
    agents: [
      agentFixture({ id: "ceo", kind: "ceo", name: "CEO", officeId: "co" }),
      agentFixture({ id: "camille", name: "Camille", officeId: "studio" }),
    ],
    tasks: [taskFixture({ id: "t1", officeId: "co", agentId: "ceo" })],
  });
  const dispatched: string[] = [];
  const delegation = composeCeoDelegation(connection.channel, {
    api: server,
    autoAssign: () => autoAssign,
    onAssigned: (task) => dispatched.push(task.id),
  });
  delegation.start();
  connection.start("ws://bridge.test:4317", "tok");
  transport.last.open();
  transport.last.receive(HELLO);
  const forwarded = () =>
    transport.last.sent.flatMap((command) => (command.type === "Forward" ? [command.message] : []));
  return { transport, delegation, server, forwarded, dispatched };
}

const brief = { id: "t1", title: "Corriger le bouton", description: "Sur mobile" };

describe("répartition par le CEO : du clic à l'affectation (faux transport, faux serveur)", () => {
  it("envoie ceo.decide avec l'équipe, reçoit la proposition, l'accepte : la tâche change de bureau", async () => {
    const pc = setup();
    pc.delegation.request(brief);
    await flush();
    const sent = pc.forwarded().filter((m) => m.type === "ceo.decide");
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      task: brief,
      model: "",
      team: [{ agentId: "camille", name: "Camille", officeName: "Studio Web" }],
    });
    const requestId = (sent[0] as unknown as { requestId: string }).requestId;

    pc.transport.last.receiveMessage({ type: "ceo.thinking", requestId, taskId: "t1" });
    expect(pc.delegation.getState().requests.t1?.phase).toBe("thinking");
    pc.transport.last.receiveMessage({
      type: "ceo.decided",
      requestId,
      taskId: "t1",
      decision: { kind: "assign", agentId: "camille", reason: "Elle fait du front." },
    });
    expect(pc.delegation.getState().requests.t1?.phase).toBe("proposal");

    const accepted = await pc.delegation.accept("t1");
    expect(accepted.ok).toBe(true);
    expect(pc.server.tasks[0]).toMatchObject({ officeId: "studio", agentId: "camille" });
    expect(pc.dispatched).toEqual(["t1"]);
  });

  it("mode direct : la décision est appliquée sans confirmation, mais validée par le serveur", async () => {
    const pc = setup(true);
    pc.delegation.request(brief);
    await flush();
    const requestId = (
      pc.forwarded().find((m) => m.type === "ceo.decide") as unknown as { requestId: string }
    ).requestId;
    pc.transport.last.receiveMessage({
      type: "ceo.decided",
      requestId,
      taskId: "t1",
      decision: { kind: "assign", agentId: "camille", reason: "Front." },
    });
    await flush();
    expect(pc.delegation.getState().requests.t1).toMatchObject({ phase: "assigned", auto: true });
    expect(pc.server.tasks[0]?.agentId).toBe("camille");
  });

  it("une réponse hors schéma ne casse rien : retour au choix manuel", async () => {
    const pc = setup();
    pc.delegation.request(brief);
    await flush();
    const requestId = (
      pc.forwarded().find((m) => m.type === "ceo.decide") as unknown as { requestId: string }
    ).requestId;
    pc.transport.last.receiveMessage({
      type: "ceo.decided",
      requestId,
      taskId: "t1",
      decision: { kind: "assign", reason: "" },
    });
    expect(pc.delegation.getState().requests.t1).toMatchObject({
      phase: "failed",
      failure: "invalid_decision",
    });
  });

  it("la liaison perdue pendant la décision l'abandonne avec un message", async () => {
    const pc = setup();
    pc.delegation.request(brief);
    await flush();
    pc.transport.last.serverClose(1006);
    expect(pc.delegation.getState().requests.t1).toMatchObject({
      phase: "failed",
      failure: "not_linked",
    });
  });
});
