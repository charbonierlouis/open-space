import { describe, expect, it } from "vitest";
import { MAX_CEO_BRIEF_FIELD_LENGTH, MAX_CEO_TEAM_SIZE } from "@open-space/shared/domain";
import { agentFixture, officeFixture, taskFixture } from "../../../testing/organisation-fixtures";
import { DISPATCH_LEASE_MS } from "./task";
import { buildCeoTeam } from "./ceo-team";

const NOW = 100_000;
const web = officeFixture({ id: "web", name: "Studio Web", workingDirectory: "site" });
const ceoOffice = officeFixture({ id: "ceo-office", kind: "ceo", workingDirectory: "" });
const ceo = agentFixture({ id: "ceo", kind: "ceo", officeId: "ceo-office" });
const camille = agentFixture({
  id: "camille",
  name: "Camille",
  role: "Dev front",
  officeId: "web",
});

describe("buildCeoTeam", () => {
  it("décrit chaque agent avec son bureau et son projet, hors CEO et agents sans bureau", () => {
    const loose = agentFixture({ id: "loose", officeId: null });
    expect(buildCeoTeam([ceo, camille, loose], [ceoOffice, web], [], NOW)).toEqual([
      {
        agentId: "camille",
        name: "Camille",
        role: "Dev front",
        officeId: "web",
        officeName: "Studio Web",
        project: "site",
        busy: false,
      },
    ]);
  });

  it("équipe vide quand il n'y a que le CEO", () => {
    expect(buildCeoTeam([ceo], [ceoOffice], [], NOW)).toEqual([]);
  });

  it("busy : tâche en cours, qui tourne ailleurs ou réservée ; pas pour une tâche à faire ou terminée", () => {
    const team = (tasks: ReturnType<typeof taskFixture>[]) =>
      buildCeoTeam([camille], [web], tasks, NOW)[0]?.busy;
    const mine = { agentId: "camille", officeId: "web" };
    expect(team([taskFixture({ ...mine, status: "in_progress" })])).toBe(true);
    expect(
      team([
        taskFixture({
          ...mine,
          failure: { kind: "running_elsewhere", message: "m", since: 1 },
        }),
      ]),
    ).toBe(true);
    expect(
      team([
        taskFixture({ ...mine, attempt: { id: "a", claimedAt: NOW - DISPATCH_LEASE_MS + 1 } }),
      ]),
    ).toBe(true);
    expect(
      team([taskFixture({ ...mine, attempt: { id: "a", claimedAt: NOW - DISPATCH_LEASE_MS } })]),
    ).toBe(false);
    expect(team([taskFixture({ ...mine, status: "todo" })])).toBe(false);
    expect(team([taskFixture({ ...mine, status: "done" })])).toBe(false);
    expect(team([taskFixture({ agentId: "autre", status: "in_progress" })])).toBe(false);
  });

  it("borne les textes au contrat du protocole", () => {
    const long = "x".repeat(MAX_CEO_BRIEF_FIELD_LENGTH + 50);
    const [member] = buildCeoTeam(
      [camille],
      [{ ...web, name: long, workingDirectory: long }],
      [],
      NOW,
    );
    expect(member?.officeName).toHaveLength(MAX_CEO_BRIEF_FIELD_LENGTH);
    expect(member?.project).toHaveLength(MAX_CEO_BRIEF_FIELD_LENGTH);
  });

  it("ne dépasse jamais MAX_CEO_TEAM_SIZE, en gardant l'ordre des agents", () => {
    const many = Array.from({ length: MAX_CEO_TEAM_SIZE + 5 }, (_, n) =>
      agentFixture({ id: `a${n}`, officeId: "web" }),
    );
    const team = buildCeoTeam(many, [web], [], NOW);
    expect(team).toHaveLength(MAX_CEO_TEAM_SIZE);
    expect(team[0]?.agentId).toBe("a0");
  });
});
