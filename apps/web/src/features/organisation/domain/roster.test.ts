import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture } from "../../../testing/organisation-fixtures";
import { groupAgentsByOffice } from "./roster";

describe("groupAgentsByOffice", () => {
  it("rattache chaque agent à son bureau, dans l'ordre reçu", () => {
    const offices = [officeFixture({ id: "a" }), officeFixture({ id: "b" })];
    const agents = [
      agentFixture({ id: "1", officeId: "a" }),
      agentFixture({ id: "2", officeId: "b" }),
      agentFixture({ id: "3", officeId: "a" }),
    ];
    const roster = groupAgentsByOffice(offices, agents);
    expect(roster["a"]?.map((agent) => agent.id)).toEqual(["1", "3"]);
    expect(roster["b"]?.map((agent) => agent.id)).toEqual(["2"]);
  });

  it("donne une liste vide à un bureau sans agent", () => {
    expect(groupAgentsByOffice([officeFixture({ id: "a" })], [])).toEqual({ a: [] });
  });

  it("ignore les agents sans bureau ou d'un bureau inconnu", () => {
    const roster = groupAgentsByOffice(
      [officeFixture({ id: "a" })],
      [agentFixture({ officeId: null }), agentFixture({ id: "x", officeId: "inconnu" })],
    );
    expect(roster).toEqual({ a: [] });
  });
});
