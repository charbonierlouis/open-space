import { describe, expect, it } from "vitest";
import { routineFixture } from "../../../testing/organisation-fixtures";
import { routinesRemovedByDismissal, routinesRemovedByOfficeClosure } from "./routine-removal";

const rose = routineFixture({ id: "r1", assignee: { kind: "agent", agentId: "rose" } });
const basile = routineFixture({ id: "r2", assignee: { kind: "agent", agentId: "basile" } });
const ceo = routineFixture({ id: "r3", assignee: { kind: "ceo" } });
const workflow = routineFixture({
  id: "r4",
  officeId: "office-1",
  assignee: { kind: "workflow", workflowId: "w" },
});
const all = [rose, basile, ceo, workflow];

describe("routinesRemovedByDismissal : renvoyer un agent", () => {
  it("supprime les routines qui lui sont confiées, pas les autres", () => {
    expect(routinesRemovedByDismissal(all, "rose").map((r) => r.id)).toEqual(["r1"]);
    expect(routinesRemovedByDismissal(all, "inconnu")).toEqual([]);
  });
});

describe("routinesRemovedByOfficeClosure : fermer un bureau", () => {
  const agents = [
    { id: "rose", officeId: "office-1" },
    { id: "basile", officeId: "office-2" },
  ];

  it("supprime les routines du bureau : workflow, CEO, et agent resté dans ce bureau", () => {
    const removed = routinesRemovedByOfficeClosure(all, "office-1", agents);
    expect(removed.map((r) => r.id)).toEqual(["r1", "r3", "r4"]);
  });

  it("la routine d'un agent parti dans un autre bureau suit l'agent", () => {
    const moved = routineFixture({
      id: "r5",
      officeId: "office-1",
      assignee: { kind: "agent", agentId: "basile" },
    });
    expect(routinesRemovedByOfficeClosure([moved], "office-1", agents)).toEqual([]);
  });

  it("une routine d'un agent sans bureau ou inconnu est supprimée", () => {
    const orphan = routineFixture({
      officeId: "office-1",
      assignee: { kind: "agent", agentId: "x" },
    });
    expect(routinesRemovedByOfficeClosure([orphan], "office-1", agents)).toEqual([orphan]);
    const idle = routineFixture({
      officeId: "office-1",
      assignee: { kind: "agent", agentId: "z" },
    });
    expect(
      routinesRemovedByOfficeClosure([idle], "office-1", [{ id: "z", officeId: null }]),
    ).toEqual([idle]);
  });

  it("ignore les routines des autres bureaux", () => {
    expect(routinesRemovedByOfficeClosure(all, "office-9", agents)).toEqual([]);
  });
});
